
const express = require("express");
const router = express.Router();

const mongoose = require("mongoose");

const Violation = require("../models/Violation");
const VideoSession = require("../models/VideoSession");
const authMiddleware = require("../middleware/authMiddleware");


// ==========================================
// POST /api/violations
// Python AI Worker gửi dữ liệu vi phạm
// KHÔNG sử dụng authMiddleware
// ==========================================

router.post("/", async (req, res) => {
    try {
        const {
            sessionId,
            trackId,
            vehicleType,
            violationType,
            timestampInVideo,
            fullImageUrl,
            cropImageUrl
        } = req.body;

        // Kiểm tra dữ liệu đầu vào
        if (
            !sessionId ||
            trackId === undefined ||
            !vehicleType ||
            !violationType ||
            timestampInVideo === undefined ||
            !fullImageUrl ||
            !cropImageUrl
        ) {
            return res.status(400).json({
                message: "Thiếu thông tin vi phạm!"
            });
        }

        // Kiểm tra định dạng sessionId
        if (!mongoose.Types.ObjectId.isValid(sessionId)) {
            return res.status(400).json({
                message: "sessionId không hợp lệ!"
            });
        }

        // Tìm video tương ứng
        const session = await VideoSession.findById(sessionId);

        if (!session) {
            return res.status(404).json({
                message: "Không tìm thấy VideoSession!"
            });
        }

        // Tạo bản ghi vi phạm
        const newViolation = new Violation({
            userId: session.userId,
            sessionId: session._id,
            trackId,
            vehicleType,
            violationType,
            timestampInVideo,
            fullImageUrl,
            cropImageUrl
        });

        // Lưu vào MongoDB
        await newViolation.save();

        // Lấy Socket.IO từ Express
        const io = req.app.get("io");

        // Gửi thông báo đến phòng của user sở hữu video
        io.to(session.userId.toString()).emit(
            "new_violation",
            newViolation
        );

        return res.status(201).json({
            message: "Đã lưu vi phạm và gửi thông báo real-time!",
            violation: newViolation
        });

    } catch (error) {
        console.error("Create Violation Error:", error);

        return res.status(500).json({
            message: "Lỗi khi lưu dữ liệu vi phạm!",
            error: error.message
        });
    }
});


// ==========================================
// GET /api/violations
// Lấy danh sách vi phạm của user đăng nhập
// CÓ sử dụng authMiddleware
// ==========================================

router.get("/", authMiddleware, async (req, res) => {
    try {
        // Chỉ lấy vi phạm thuộc user hiện tại
        const filter = {
            userId: req.userId
        };

        // Lọc theo sessionId nếu có
        if (req.query.sessionId) {
            filter.sessionId = req.query.sessionId;
        }

        // Lọc theo loại phương tiện
        if (req.query.vehicleType) {
            filter.vehicleType = req.query.vehicleType;
        }

        // Lọc theo loại vi phạm
        if (req.query.violationType) {
            filter.violationType = req.query.violationType;
        }

        // Truy vấn MongoDB
        const violations = await Violation.find(filter)
            .sort({ createdAt: -1 });

        return res.status(200).json({
            total: violations.length,
            violations
        });

    } catch (error) {
        console.error("Get Violations Error:", error);

        return res.status(500).json({
            message: "Lỗi khi lấy danh sách vi phạm!",
            error: error.message
        });
    }
});


module.exports = router;
