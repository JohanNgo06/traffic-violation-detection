
const mongoose = require("mongoose");

const violationSchema = new mongoose.Schema({
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true
    },

    sessionId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "VideoSession",
        required: true
    },

    trackId: {
        type: Number,
        required: true
    },

    vehicleId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Vehicle",
        default: null
    },

    vehicleType: {
        type: String,
        enum: ["motorbike", "car", "truck", "bus"]
    },

    violationType: {
        type: String,
        enum: ["RED_LIGHT", "WRONG_LANE", "WRONG_WAY", "SPEEDING"],
        required: true
    },

    licensePlate: {
        type: String,
        default: null,
        trim: true
    },

    normalizedPlate: {
        type: String,
        default: null,
        trim: true,
        uppercase: true
    },

    plateImageUrl: {
        type: String,
        default: null
    },

    timestampInVideo: {
        type: String
    },

    fullImageUrl: {
        type: String
    },

    cropImageUrl: {
        type: String
    },

    fineAmount: {
        type: Number,
        default: null,
        min: 0
    },

    decreeClause: {
        type: String,
        default: null
    },

    status: {
        type: String,
        enum: ["PENDING", "VERIFIED", "REJECTED"],
        default: "PENDING"
    },

    createdAt: {
        type: Date,
        default: Date.now
    }
});

violationSchema.index(
    { sessionId: 1, trackId: 1, violationType: 1 },
    { unique: true }
);

const Violation = mongoose.model("Violation", violationSchema);

module.exports = Violation;
