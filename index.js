import express from 'express'
import cors from 'cors'
import dotenv from 'dotenv'
dotenv.config()
import cookieParser from 'cookie-parser'
import morgan from 'morgan'
import helmet from 'helmet'
import connectDB from './config/connectDB.js'
import userRouter from './route/user.route.js'
import categoryRouter from './route/category.route.js'
import uploadRouter from './route/upload.router.js'
import subCategoryRouter from './route/subCategory.route.js'
import productRouter from './route/product.route.js'
import cartRouter from './route/cart.route.js'
import addressRouter from './route/address.route.js'
import orderRouter from './route/order.route.js'
import paymentsRouter from './route/payments.route.js'

const app = express()

// Trust Render's reverse proxy (important for secure cookies & headers in production)
app.set("trust proxy", 1)

// Single clean request logger
app.use(morgan((tokens, req, res) =>
  `${tokens.method(req, res)} ${req.path} ${tokens.status(req, res)} ${tokens["response-time"](req, res)} ms`
))

// Always allow production frontend + any extra origins from CORS_ORIGIN env var
const envOrigins = process.env.CORS_ORIGIN
  ? process.env.CORS_ORIGIN
      .split(",")
      .map((origin) => origin.trim().replace(/^["']|["']$/g, "").replace(/\/$/, ""))
      .filter(Boolean)
  : []

const corsOrigins = Array.from(new Set([
  "https://grozaar.vercel.app",
  ...envOrigins,
]))

const corsOptions = {
  origin: (origin, callback) => {
    // Allow requests with no origin (curl, Postman, mobile apps, server-to-server)
    if (!origin) return callback(null, true)

    const normalizedOrigin = origin.replace(/\/$/, "")
    if (corsOrigins.includes(normalizedOrigin)) {
      return callback(null, true)
    }

    if (process.env.NODE_ENV !== "production") {
      try {
        const { hostname, protocol } = new URL(normalizedOrigin)
        const isLocalOrigin = ["localhost", "127.0.0.1", "[::1]"].includes(hostname)
        return callback(null, isLocalOrigin && ["http:", "https:"].includes(protocol))
      } catch {
        return callback(null, false)
      }
    }

    // Log rejected origins in Render logs so you can spot mismatches immediately
    console.warn(`Blocked by CORS: ${origin} | Allowed: ${corsOrigins.join(", ")}`)
    return callback(null, false)
  },
  credentials: true,
  allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With"],
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
}

// 1. Apply CORS before Helmet, body parsers, and routes
app.use(cors(corsOptions))

// 2. Security & body-parsing middleware
app.use(helmet({
  crossOriginResourcePolicy: false,
}))
app.use(express.json())
app.use(express.urlencoded({ extended: true }))
app.use(cookieParser())

// 3. Health & root routes
const PORT = Number(process.env.PORT) || 6502
app.get("/healthz", (req, res) => res.send("ok"))
app.get("/", (request, response) => {
  response.json({
    message: "Server is running " + PORT
  })
})

// 4. API routes
app.use('/user', userRouter)
app.use("/category", categoryRouter)
app.use("/file", uploadRouter)
app.use("/subcategory", subCategoryRouter)
app.use("/product", productRouter)
app.use("/cart", cartRouter)
app.use("/address", addressRouter)
app.use("/order", orderRouter)
app.use("/payments", paymentsRouter)

connectDB().then(() => app.listen(PORT, "0.0.0.0"))
