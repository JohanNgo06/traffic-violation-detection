
const mongoose = require("mongoose");

// Khai báo cấu trúc Violation
const violationSchema = new mongoose.Schema({

    // ID người dùng sở hữu vi phạm
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true
    },

    // ID phiên video phát hiện vi phạm
    sessionId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "VideoSession",
        required: true
    },

    // ID phương tiện được AI theo dõi
    trackId: {
        type: Number
    },

    // Loại phương tiện
    vehicleType: {
        type: String,
        enum: ["motorbike", "car", "truck", "bus"]
    },

    // Loại vi phạm giao thông
    violationType: {
        type: String,
        enum: ["RED_LIGHT", "WRONG_LANE", "WRONG_WAY", "SPEEDING"]
    },

    // Thời điểm xảy ra vi phạm trong video
    timestampInVideo: {
        type: String
    },

    // Đường dẫn ảnh toàn cảnh
    fullImageUrl: {
        type: String
    },

    // Đường dẫn ảnh phương tiện vi phạm
    cropImageUrl: {
        type: String
    },

    // Thời gian lưu dữ liệu
    createdAt: {
        type: Date,
        default: Date.now
    }

});

// Tạo Model Violation
const Violation = mongoose.model("Violation", violationSchema);

// Xuất Model
module.exports = Violation;
