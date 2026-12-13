
const mongoose = require("mongoose");

const fineRuleSchema = new mongoose.Schema(
    {
        violationType: {
            type: String,
            enum: ["RED_LIGHT", "WRONG_LANE", "WRONG_WAY", "SPEEDING"],
            required: true
        },

        vehicleType: {
            type: String,
            enum: ["motorbike", "car", "truck", "bus"],
            required: true
        },

        minFine: {
            type: Number,
            required: true,
            min: 0
        },

        maxFine: {
            type: Number,
            required: true,
            min: 0
        },

        defaultFine: {
            type: Number,
            required: true,
            min: 0
        },

        decreeClause: {
            type: String,
            required: true
        }
    },
    {
        timestamps: true
    }
);

fineRuleSchema.index(
    { violationType: 1, vehicleType: 1 },
    { unique: true }
);
console.log("FineRule model type:", typeof mongoose.model("FineRule", fineRuleSchema).countDocuments);
module.exports = mongoose.model("FineRule", fineRuleSchema);
