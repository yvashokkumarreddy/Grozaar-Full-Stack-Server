import ProductModel from "../models/product.model.js";
import CategoryModel from "../models/category.model.js";
import SubCategoryModel from "../models/subCategory.model.js";
import { createProductRecord, DuplicateProductError, ProductValidationError } from "../services/product.service.js";
import { createProductImportTemplate } from "../utils/productImportTemplate.js";

export const createProductController = async(request,response)=>{
    try {
        const saveProduct = await createProductRecord(request.body);

        return response.json({
            message : "Product Created Successfully",
            data : saveProduct,
            error : false,
            success : true
        });

    } catch (error) {
        if (error instanceof ProductValidationError) {
            return response.status(400).json({
                message: error.message,
                error: true,
                success: false,
            });
        }
        if (error instanceof DuplicateProductError) {
            return response.status(409).json({
                message: error.message,
                error: true,
                success: false,
            });
        }
        console.error("Product creation failed:", error);
        return response.status(500).json({
            message : "Unable to create product.",
            error : true,
            success : false
        });
    }
}


export const getProductController = async(request,response)=>{
    try {
        
        let { page, limit, search } = request.body 

        if(!page){
            page = 1
        }

        if(!limit){
            limit = 10
        }

        const query = search ? {
            $text : {
                $search : '%search%'
            }
        } : {}

        const skip = (page - 1) * limit

        const [data,totalCount] = await Promise.all([
            ProductModel.find(query).sort({createdAt : -1 }).skip(skip).limit(limit).lean()
            // .populate('Category')
            ,
            ProductModel.countDocuments(query)
        ])

        return response.json({
            message : "Product data",
            error : false,
            success : true,
            totalCount : totalCount,
            totalNoPage : Math.ceil( totalCount / limit),
            data : data
        })
    } catch (error) {
        return response.status(500).json({
            message : error.message || error,
            error : true,
            success : false
        })
    }
}

export const getProductByCategory = async(request,response)=>{
    try {
        const { categoryId } = request.body 
        // console.log("categoryId",categoryId,"=======")
        if(!categoryId){
            return response.status(400).json({
                message : "provide category id",
                error : true,
                success : false
            })
        }

        const product = await ProductModel.find({ 
            categoryId :  categoryId 
        }).limit(15).lean()

        return response.json({
            message : "category product list",
            data : product,
            error : false,
            success : true
        })
    } catch (error) {
        return response.status(500).json({
            message : error.message || error,
            error : true,
            success : false
        })
    }
}

export const getProductByCategoryAndSubCategory  = async(request,response)=>{
    try {
        const { categoryId,subCategoryId,page,limit } = request.body
        if(!categoryId || !subCategoryId){
            return response.status(400).json({
                message : "Provide categoryId and subCategoryId",
                error : true,
                success : false
            })
        }

        if(!page){
            page = 1
        }

        if(!limit){
            limit = 10
        }

        const query = {
            categoryId : { $in :categoryId  },
            subCategoryId : { $in : subCategoryId }
        }

        const skip = (page - 1) * limit

        const [data,dataCount] = await Promise.all([
            ProductModel.find(query).sort({createdAt : -1 }).skip(skip).limit(limit).lean(),
            ProductModel.countDocuments(query)
        ])

        return response.json({
            message : "Product list",
            data : data,
            totalCount : dataCount,
            page : page,
            limit : limit,
            success : true,
            error : false
        })

    } catch (error) {
        return response.status(500).json({
            message : error.message || error,
            error : true,
            success : false
        })
    }
}

export const  getProductDetails = async(request,response)=>{
    try {
        const { productId } = request.body 
        const product = await ProductModel.findOne({ productId : Number(productId) }).lean()

        return response.json({
            message : "product details",
            data : product,
            error : false,
            success : true
        })

    } catch (error) {
        return response.status(500).json({
            message : error.message || error,
            error : true,
            success : false
        })
    }
}

export const updateProductDetails = async(request,response)=>{
    try {
        const { productId } = request.body 

        if(!productId){
            return response.status(400).json({
                message : "provide product productId",
                error : true,
                success : false
            })
        }

        const updateProduct = await ProductModel.updateOne({ productId : productId },{
            ...request.body
        })

        return response.json({
            message : "updated successfully",
            data : updateProduct,
            error : false,
            success : true
        })

    } catch (error) {
        return response.status(500).json({
            message : error.message || error,
            error : true,
            success : false
        })
    }
}

export const deleteProductDetails = async(request,response)=>{
    try {
        const { productId } = request.body 

        if(!productId){
            return response.status(400).json({
                message : "provide productId ",
                error : true,
                success : false
            })
        }

        const deleteProduct = await ProductModel.deleteOne({productId : productId })

        return response.json({
            message : "Delete successfully",
            error : false,
            success : true,
            data : deleteProduct
        })
    } catch (error) {
        return response.status(500).json({
            message : error.message || error,
            error : true,
            success : false
        })
    }
}

export const searchProduct = async (req, res) => {
  try {
    let { search, page, limit } = req.body;

    page = page ? parseInt(page) : 1;
    limit = limit ? parseInt(limit) : 10;

    const skip = (page - 1) * limit;

    // Case-insensitive search on product name
    const query = search
      ? { name: { $regex: search, $options: "i" } }
      : {};

    const [data, totalCount] = await Promise.all([
      ProductModel.find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      ProductModel.countDocuments(query),
    ]);

    return res.json({
      message: "Product data",
      success: true,
      error: false,
      data: data,
      totalCount: totalCount,
      totalPage: Math.ceil(totalCount / limit),
      page: page,
      limit: limit,
    });
  } catch (error) {
    console.error("Product details request failed:", error);
    return res.status(500).json({
      message: error.message || "Server Error",
      success: false,
      error: true,
    });
  }
};






// export const downloadProductTemplate = async (req, res, next) => {
//   try {

//     console.log("eerror")
//     const filePath = path.join(__dirname, "../templates/Product_Import_Template.xlsx");
//     console.log("filePath",filePath)
//     res.setHeader(
//       "Content-Type",
//       "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
//     );
//     res.setHeader(
//       "Content-Disposition",
//       "attachment; filename=Product_Import_Template.xlsx"
//     );

//     res.sendFile(filePath, (err) => {
//       if (err) {
//         console.error("SendFile Error:", err);
//         res.status(500).json({ message: "Error sending template" });
//       }
//     });
//   } catch (error) {
//     console.error("Download error:", error);
//     next(error)
//     res.status(500).json({ message: "Error downloading template" });
//   }
// };



// import path from "path";

// import ExcelJS from "exceljs";
export const downloadProductTemplate = async (req, res) => {
  try {
    const [categories, subCategories] = await Promise.all([
      CategoryModel.find({}, { categoryId: 1, name: 1 }).sort({ categoryId: 1 }).lean(),
      SubCategoryModel.find({}, { subCategoryId: 1, categoryId: 1, name: 1 })
        .sort({ subCategoryId: 1 })
        .lean(),
    ]);
    const workbookBuffer = await createProductImportTemplate({ categories, subCategories });
    res.setHeader("Content-Disposition", "attachment; filename=ProductImportTemplate.xlsx");
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    return res.send(workbookBuffer);
  } catch (err) {
    console.error("Template download failed:", err);
    return res.status(500).json({ message: "Unable to generate product import template." });
  }
};
