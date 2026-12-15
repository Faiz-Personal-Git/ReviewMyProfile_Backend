import ShippingAddress from "../models/shippingAddress.model.js";
import Order from "../models/order.model.js";
import { createShippingSnapshot } from "../services/shippingAddress.service.js";

const fields = ["fullName", "phone", "phoneCountryCode", "email", "alternatePhone", "alternatePhoneCountryCode", "addressLine1", "addressLine2", "city", "state", "postalCode", "country"];
const requiredFields = ["fullName", "phone", "addressLine1", "city", "state", "postalCode", "country"];

function normalizeAddress(input = {}) {
    return Object.fromEntries(fields.map((field) => [field, typeof input[field] === "string" ? input[field].trim() : ""]));
}

function validateAddress(address) {
    if (requiredFields.some((field) => !address[field])) return "Complete the recipient, phone, address, city, state, postal code, and country fields.";
    if (address.fullName.length > 100 || address.phone.length > 30 || address.email.length > 254 || address.addressLine1.length > 200 || address.addressLine2.length > 200 || address.city.length > 100 || address.state.length > 100 || address.postalCode.length > 20 || address.country.length > 100) return "One or more shipping fields are too long.";
    if (address.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address.email)) return "Enter a valid shipping email address.";
    if (!/^\+\d{1,4}$/.test(address.phoneCountryCode)) return "Choose a valid country calling code.";
    if (!/^\d{4,15}$/.test(address.phone)) return "Enter a valid mobile number using digits only.";
    if (address.alternatePhone && (!/^\+\d{1,4}$/.test(address.alternatePhoneCountryCode) || !/^\d{4,15}$/.test(address.alternatePhone))) return "Enter a valid alternate phone number using digits only.";
    return "";
}

export async function getMyShippingAddress(req, res, next) {
    try {
        const address = await ShippingAddress.findOne({ userId: req.user.id }).sort({ isDefault: -1, updatedAt: -1 });
        return res.status(200).json({ success: true, data: address || null });
    } catch (error) { next(error); }
}

export async function saveMyShippingAddress(req, res, next) {
    try {
        const addressData = normalizeAddress(req.body || {});
        const validationError = validateAddress(addressData);
        if (validationError) return res.status(400).json({ success: false, message: validationError });

        let address = await ShippingAddress.findOne({ userId: req.user.id }).sort({ isDefault: -1, updatedAt: -1 });
        if (address) {
            address.set({ ...addressData, isDefault: true });
            await address.save();
            await ShippingAddress.updateMany({ userId: req.user.id, _id: { $ne: address._id }, isDefault: true }, { $set: { isDefault: false } });
        } else {
            address = await ShippingAddress.create({ ...addressData, userId: req.user.id, isDefault: true });
        }
        await Order.updateMany(
            { userId: req.user.id, billingType: "one_time", paymentStatus: { $in: ["pending", "paid"] }, shippingStatus: "pending", shippingAddressId: null },
            { $set: { shippingAddressId: address._id, shippingSnapshot: createShippingSnapshot(address) } }
        );
        return res.status(200).json({ success: true, message: "Shipping details saved.", data: address });
    } catch (error) { next(error); }
}
