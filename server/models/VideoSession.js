
const mongoose = require("mongoose");

// Khai báo cấu trúc VideoSession
const videoSessionSchema = new mongoose.Schema({

    // ID người dùng sở hữu video
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true
    },

    // Tên video
    title: {
        type: String,
        required: true
    },

    // Đường dẫn video
    videoUrl: {
        type: String
    },

    // Đường dẫn ảnh đầu tiên của video
    firstFrameUrl: {
        type: String
    },

    // Chiều rộng video
    width: {
        type: Number
    },

    // Chiều cao video
    height: {
        type: Number
    },

    // Cấu hình vùng nhận diện ROI
    roiConfig: {
        type: Object,
        default: {}
    },

    // Trạng thái xử lý video
    status: {
        type: String,
        enum: ["pending", "processing", "completed"],
        default: "pending"
    },

    // Thời gian tạo
    createdAt: {
        type: Date,
        default: Date.now
    }

});

// Tạo Model VideoSession
const VideoSession = mongoose.model(
    "VideoSession",
    videoSessionSchema
);

// Xuất Model
module.exports = VideoSession;
