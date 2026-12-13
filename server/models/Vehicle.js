
const mongoose = require("mongoose");

const vehicleSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        normalizedPlate: {
            type: String,
            required: true,
            uppercase: true,
            trim: true
        },

        displayPlate: {
            type: String,
            required: true,
            trim: true
        },

        vehicleType: {
            type: String,
            enum: ["motorbike", "car", "truck", "bus"],
            required: true
        },

        violationCount: {
            type: Number,
            default: 0,
            min: 0
        },

        totalFineAmount: {
            type: Number,
            default: 0,
            min: 0
        },

        lastViolationAt: {
            type: Date,
            default: null
        }
    },
    {
        timestamps: true
    }
);

// Mỗi người dùng không có hai hồ sơ cùng biển số
vehicleSchema.index(
    { userId: 1, normalizedPlate: 1 },
    { unique: true }
);

module.exports = mongoose.model("Vehicle", vehicleSchema);
