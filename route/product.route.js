import { Router } from 'express'
import auth from '../middleware/auth.js'
import { createProductController, deleteProductDetails, downloadProductTemplate, getProductByCategory, getProductByCategoryAndSubCategory, getProductController, getProductDetails, searchProduct, updateProductDetails } from '../controllers/product.controller.js'
import { admin } from '../middleware/Admin.js'
import {
  getProductImportJobController,
  importProductsController,
  startProductImportJobController,
  validateProductImportController,
} from '../controllers/productImport.controller.js'
import { uploadProductWorkbook } from '../middleware/productImportUpload.js'

const productRouter = Router()

productRouter.post('/create',auth,admin,createProductController)
productRouter.post('/import/validate',auth,admin,uploadProductWorkbook,validateProductImportController)
productRouter.post('/import/jobs',auth,admin,uploadProductWorkbook,startProductImportJobController)
productRouter.get('/import/jobs/:jobId',auth,admin,getProductImportJobController)
productRouter.post('/import',auth,admin,uploadProductWorkbook,importProductsController)
productRouter.post('/get',getProductController)
productRouter.post("/get-product-by-category",getProductByCategory)
productRouter.post('/get-pruduct-by-category-and-subcategory',getProductByCategoryAndSubCategory)
productRouter.post('/get-product-details',getProductDetails)
productRouter.put('/update-product-details',auth,admin,updateProductDetails)
productRouter.delete('/delete-product',auth,admin,deleteProductDetails)
productRouter.post('/search-product',searchProduct)
productRouter.post('/download-template', downloadProductTemplate);

export default productRouter