import { google } from "googleapis";
import { MAX_IMAGE_FILE_SIZE } from "./productImport.constants.js";

const DRIVE_READ_SCOPE = "https://www.googleapis.com/auth/drive.readonly";
const ALLOWED_IMAGE_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
]);

export class GoogleDriveConfigurationError extends Error {
  constructor() {
    super("Google Drive import is not configured. Set the service-account and folder environment variables.");
    this.name = "GoogleDriveConfigurationError";
    this.code = "GOOGLE_DRIVE_NOT_CONFIGURED";
  }
}

export class DriveImageError extends Error {
  constructor(message) {
    super(message);
    this.name = "DriveImageError";
    this.code = "DRIVE_IMAGE_ERROR";
  }
}

export function isGoogleDriveConfigured() {
  const serviceAccountEmail = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  const privateKey = process.env.GOOGLE_PRIVATE_KEY;
  const folderId = process.env.GOOGLE_DRIVE_FOLDER_ID;
  return Boolean(
    serviceAccountEmail?.includes("@") &&
    privateKey?.includes("-----BEGIN PRIVATE KEY-----") &&
    folderId &&
    !folderId.startsWith("replace_with_")
  );
}

export function assertGoogleDriveConfigured() {
  if (!isGoogleDriveConfigured()) {
    throw new GoogleDriveConfigurationError();
  }
}

function createDriveClient() {
  assertGoogleDriveConfigured();
  const auth = new google.auth.JWT({
    email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
    key: process.env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, "\n"),
    scopes: [DRIVE_READ_SCOPE],
  });
  return google.drive({ version: "v3", auth });
}

function escapeDriveQuery(value) {
  return value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

function hasExpectedImageSignature(buffer, mimeType) {
  if (mimeType === "image/jpeg") {
    return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimeType === "image/png") {
    return buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  }
  if (mimeType === "image/gif") {
    return buffer.subarray(0, 6).toString("ascii") === "GIF87a" ||
      buffer.subarray(0, 6).toString("ascii") === "GIF89a";
  }
  if (mimeType === "image/webp") {
    return buffer.length >= 12 &&
      buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
      buffer.subarray(8, 12).toString("ascii") === "WEBP";
  }
  if (mimeType === "image/avif") {
    return buffer.length >= 12 &&
      buffer.subarray(4, 8).toString("ascii") === "ftyp" &&
      ["avif", "avis"].includes(buffer.subarray(8, 12).toString("ascii"));
  }
  return false;
}

async function readImageStream(stream) {
  const chunks = [];
  let size = 0;
  for await (const chunk of stream) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_IMAGE_FILE_SIZE) {
      stream.destroy?.();
      throw new DriveImageError(`Image exceeds the ${MAX_IMAGE_FILE_SIZE / 1024 / 1024} MB size limit.`);
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks, size);
}

async function listNamedChildren(drive, folderId, name) {
  let pageToken;
  const matches = [];
  do {
    let response;
    try {
      response = await drive.files.list({
        q: `'${escapeDriveQuery(folderId)}' in parents and name = '${escapeDriveQuery(name)}' and trashed = false`,
        fields: "nextPageToken,files(id,name,mimeType,size)",
        pageSize: 1000,
        pageToken,
        supportsAllDrives: true,
        includeItemsFromAllDrives: true,
        spaces: "drive",
      });
    } catch (error) {
      if ([401, 403].includes(Number(error?.response?.status || error?.code))) {
        throw new DriveImageError(
          "Unable to access the Drive folder. Confirm Drive API access and share the folder with the service account as Viewer."
        );
      }
      throw new DriveImageError("Unable to search the configured Drive folder.");
    }
    matches.push(...(response.data.files || []).filter((file) => file.name === name));
    pageToken = response.data.nextPageToken;
  } while (pageToken);
  return matches;
}

async function findUniqueFolder(drive, parentFolderId, name, description) {
  const matches = (await listNamedChildren(drive, parentFolderId, name))
    .filter((file) => file.mimeType === "application/vnd.google-apps.folder");
  if (matches.length > 1) {
    throw new DriveImageError(`Drive ${description} folder "${name}" is ambiguous.`);
  }
  if (!matches[0]) {
    throw new DriveImageError(`Drive ${description} folder "${name}" was not found.`);
  }
  return matches[0].id;
}

async function downloadValidatedImage(drive, file) {
  if (!ALLOWED_IMAGE_MIME_TYPES.has(file.mimeType)) {
    throw new DriveImageError(`Image "${file.name}" has an unsupported image type.`);
  }

  const declaredSize = Number(file.size);
  if (!Number.isFinite(declaredSize) || declaredSize <= 0) {
    throw new DriveImageError(`Image "${file.name}" has an invalid or unavailable file size.`);
  }
  if (declaredSize > MAX_IMAGE_FILE_SIZE) {
    throw new DriveImageError(`Image "${file.name}" exceeds the ${MAX_IMAGE_FILE_SIZE / 1024 / 1024} MB size limit.`);
  }

  let response;
  try {
    response = await drive.files.get(
      { fileId: file.id, alt: "media", supportsAllDrives: true },
      { responseType: "stream" }
    );
  } catch {
    throw new DriveImageError(`Unable to download image "${file.name}" from the Drive folder.`);
  }
  const buffer = await readImageStream(response.data);
  if (buffer.length === 0 || !hasExpectedImageSignature(buffer, file.mimeType)) {
    throw new DriveImageError(`Image "${file.name}" content does not match its declared image type.`);
  }

  return {
    originalname: file.name,
    mimetype: file.mimeType,
    size: buffer.length,
    buffer,
  };
}

export function createDriveImageResolver(options = {}) {
  const drive = options.drive || createDriveClient();
  const folderId = options.folderId || process.env.GOOGLE_DRIVE_FOLDER_ID;
  if (!folderId) {
    throw new GoogleDriveConfigurationError();
  }

  const folderIdCache = new Map();
  const resolveFolder = (parentFolderId, name, description) => {
    const cacheKey = `${parentFolderId}\u0000${name}`;
    if (!folderIdCache.has(cacheKey)) {
      folderIdCache.set(
        cacheKey,
        findUniqueFolder(drive, parentFolderId, name, description)
      );
    }
    return folderIdCache.get(cacheKey);
  };

  return async function resolveImage(fileName, { categoryName, subCategoryName, productName } = {}) {
    if (![categoryName, subCategoryName, productName].every(
      (name) => typeof name === "string" && name.length > 0
    )) {
      throw new DriveImageError(
        "Category, subcategory, and product names are required to locate the image folder."
      );
    }

    const categoryFolderId = await resolveFolder(folderId, categoryName, "category");
    const subCategoryFolderId = await resolveFolder(
      categoryFolderId,
      subCategoryName,
      "subcategory"
    );
    const productFolderId = await resolveFolder(
      subCategoryFolderId,
      productName,
      "product"
    );
    const matches = (await listNamedChildren(drive, productFolderId, fileName))
      .filter((file) => file.mimeType !== "application/vnd.google-apps.folder");
    if (matches.length > 1) {
      throw new DriveImageError(
        `Image "${fileName}" is ambiguous in product folder "${productName}".`
      );
    }
    const file = matches[0];
    if (!file) {
      throw new DriveImageError(
        `Image "${fileName}" was not found in product folder "${productName}".`
      );
    }
    return downloadValidatedImage(drive, file);
  };
}

export function resolveDriveImage(fileName, options = {}) {
  return createDriveImageResolver(options)(fileName, options);
}
