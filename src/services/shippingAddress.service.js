import ShippingAddress from "../models/shippingAddress.model.js";

export async function getShippingAddressForOrder(userId, order) {
    const address = await ShippingAddress.findOne({ userId }).sort({ isDefault: -1, updatedAt: -1 });
    if (address) return address;
    if (order?.shippingAddressId) return ShippingAddress.findOne({ _id: order.shippingAddressId, userId });
    return null;
}

export function createShippingSnapshot(address) {
    return {
        fullName: address.fullName,
        phone: address.phone,
        email: address.email || "",
        addressLine1: address.addressLine1,
        addressLine2: address.addressLine2,
        city: address.city,
        state: address.state,
        country: address.country,
        postalCode: address.postalCode
    };
}
