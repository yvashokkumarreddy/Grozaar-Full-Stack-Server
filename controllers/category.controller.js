import CategoryModel from "../models/category.model.js";
import SubCategoryModel from "../models/subCategory.model.js";
import ProductModel from "../models/product.model.js";
import CounterModel from "../models/CounterModel.js";

export const AddCategoryController = async(request,response)=>{
    try {
        const { name , image } = request.body 

        if(!name || !image){
            return response.status(400).json({
                message : "Enter required fields",
                error : true,
                success : false
            })
        }

        const lastCategory = await CategoryModel.findOne().sort({categoryId: -1});
        const category_id = lastCategory?lastCategory.categoryId + 1 : 1;
        // console.log(counter) 
        const addCategory = new CategoryModel({
            name,
            image,
            categoryId: category_id
        })

        const saveCategory = await addCategory.save()

        if(!saveCategory){
            return response.status(500).json({
                message : "Not Created",
                error : true,
                success : false
            })
        }

        return response.json({
            message : "Add Category",
            data : saveCategory,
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

export const getCategoryController = async(request,response)=>{
    try {
        
        const data = await CategoryModel.find().sort({ createdAt : -1 }).lean()

        return response.json({
            data : data,
            error : false,
            success : true
        })
    } catch (error) {
        return response.status(500).json({
            message : error.messsage || error,
            error : true,
            success : false
        })
    }
}

export const updateCategoryController = async(request,response)=>{
    try {
        const { categoryId ,name, image } = request.body 
        let update;
        // console.log("k34567890",categoryId)
        if(categoryId ==undefined){
        update = await CategoryModel.updateOne({
            categoryId : categoryId
        },{
           name, 
           image 
        })
    }

        return response.json({
            message : "Updated Category",
            success : true,
            error : false,
            data : update
        })
    } catch (error) {
        return response.status(500).json({
            message : error.message || error,
            error : true,
            success : false
        })
    }
}


export const assignCategoryIdToExisting = async () => {
  try {
    const categories = await CategoryModel.find().sort({ createdAt: 1 });
    for (let i = 0; i < categories.length; i++) {
      if (!categories[i].categoryId) {
        categories[i].categoryId = i + 1; // assign 1,2,3...
        await categories[i].save();
      }
    }
  } catch (err) {
    console.error("Error assigning categoryId:", err);
  }
};

export const deleteCategoryController = async(request,response)=>{
    try {
        const { categoryId } = request.body 

        const checkSubCategory = await SubCategoryModel.find({
            categoryId : {
                "$in" : [ categoryId ]
            }
        }).countDocuments()

        const checkProduct = await ProductModel.find({
            categoryId : {
                "$in" : [ categoryId ]
            }
        }).countDocuments()

        if(checkSubCategory >  0 || checkProduct > 0 ){
            return response.status(400).json({
                message : "Category is already use can't delete",
                error : true,
                success : false
            })
        }

        const deleteCategory = await CategoryModel.deleteOne({ categoryId : categoryId})

        return response.json({
            message : "Delete category successfully",
            data : deleteCategory,
            error : false,
            success : true
        })

    } catch (error) {
       return response.status(500).json({
            message : error.message || error,
            success : false,
            error : true
       }) 
    }
}
