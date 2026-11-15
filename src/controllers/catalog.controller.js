import Product from "../models/product.model.js";
import Plan from "../models/plan.model.js";

export async function getCatalog(req, res, next) {
    try {
        const products = await Product.find({ isActive: true }).sort({ name: 1 }).lean();
        const productIds = products.map((product) => product._id);
        const plans = await Plan.find({ productId: { $in: productIds }, isActive: true }).sort({ recurringPrice: 1 }).lean();
        const plansByProduct = new Map();
        for (const plan of plans) {
            const key = plan.productId.toString();
            plansByProduct.set(key, [...(plansByProduct.get(key) || []), plan]);
        }
        res.status(200).json({
            success: true,
            data: products.map((product) => ({ ...product, plans: plansByProduct.get(product._id.toString()) || [] }))
        });
    } catch (error) {
        next(error);
    }
}
