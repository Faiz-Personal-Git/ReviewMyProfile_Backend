import mongoose from "mongoose";

const ruleSchema = new mongoose.Schema(
    {
        field: {
            type: String,
            enum: [
                "ordersCount",
                "totalSpent",
                "aov",
                "lastOrderBefore",
                "city",
                "country",
                "segment",
                "status",
                "accountType",
            ],
            required: true,
        },
        operator: {
            type: String,
            enum: ["gt", "gte", "lt", "lte", "eq", "contains", "before"],
            required: true,
        },
        value: {
            type: mongoose.Schema.Types.Mixed,
            default: "",
        },
    },
    { _id: false }
);

const customerSegmentSchema = new mongoose.Schema(
    {
        name: { type: String, required: true, trim: true, maxlength: 120 },
        matchMode: { type: String, enum: ["all", "any"], default: "all" },
        rules: { type: [ruleSchema], default: [] },
        status: {
            type: String,
            enum: ["active", "paused", "archived"],
            default: "active",
            index: true,
        },
    },
    { timestamps: true }
);

export default mongoose.model("CustomerSegment", customerSegmentSchema);
