
const express = require("express");
const router = express.Router();

const Vehicle = require("../models/Vehicle");
const Violation = require("../models/Violation");
const authMiddleware = require("../middleware/authMiddleware");

// GET /api/vehicles
// Lấy danh sách phương tiện tái phạm (từ 2 lần trở lên)
router.get("/", authMiddleware, async (req, res) => {
    try {
        const { search, sortBy } = req.query;

        // Điều kiện tìm kiếm
        const filter = {
            userId: req.userId,
            violationCount: { $gte: 2 }
        };

        // Tìm kiếm theo biển số
        if (search) {
            const normalizedSearch = search
                .toString()
                .toUpperCase()
                .replace(/[^A-Z0-9]/g, "");

            filter.normalizedPlate = {
                $regex: normalizedSearch,
                $options: "i"
            };
        }

        // Sắp xếp kết quả
        let sort = { violationCount: -1 };

        if (sortBy === "totalFineAmount") {
            sort = { totalFineAmount: -1 };
        } else if (sortBy === "violationCount") {
            sort = { violationCount: -1 };
        }

        const vehicles = await Vehicle.find(filter)
            .sort(sort)
            .select(
                "displayPlate normalizedPlate vehicleType violationCount totalFineAmount lastViolationAt createdAt"
            );

        return res.status(200).json({
            message: "Lấy danh sách phương tiện tái phạm thành công!",
            total: vehicles.length,
            vehicles
        });

    } catch (error) {
        console.error("Lỗi lấy danh sách phương tiện:", error);

        return res.status(500).json({
            message: "Lỗi server khi lấy danh sách phương tiện!",
            error: error.message
        });
    }
});


 // GET /api/vehicles/:plate
 // Tra cứu thông tin phương tiện và toàn bộ lịch sử vi phạm
router.get("/:plate", authMiddleware, async (req, res) => {
    try {
        const normalizedPlate = req.params.plate
            .toString()
            .toUpperCase()
            .replace(/[^A-Z0-9]/g, "");

        if (!normalizedPlate) {
            return res.status(400).json({
                message: "Biển số xe không hợp lệ!"
            });
        }

        // Tìm phương tiện thuộc tài khoản đang đăng nhập
        const vehicle = await Vehicle.findOne({
            userId: req.userId,
            normalizedPlate: normalizedPlate
        });

        if (!vehicle) {
            return res.status(404).json({
                message: "Không tìm thấy phương tiện!"
            });
        }

        // Lấy toàn bộ lịch sử vi phạm theo biển số
        const violations = await Violation.find({
            userId: req.userId,
            normalizedPlate: normalizedPlate
        })
            .populate("sessionId", "title createdAt")
            .sort({ createdAt: -1 });

        const violationHistory = violations.map(item => ({
            violationId: item._id,
            session: item.sessionId ? {
                sessionId: item.sessionId._id,
                sessionTitle: item.sessionId.title,
                createdAt: item.sessionId.createdAt
            } : null,
            trackId: item.trackId,
            vehicleType: item.vehicleType,
            violationType: item.violationType,
            licensePlate: item.licensePlate,
            timestampInVideo: item.timestampInVideo,
            fullImageUrl: item.fullImageUrl,
            cropImageUrl: item.cropImageUrl,
            plateImageUrl: item.plateImageUrl,
            fineAmount: item.fineAmount || 0,
            decreeClause: item.decreeClause,
            status: item.status,
            createdAt: item.createdAt
        }));

        return res.status(200).json({
            message: "Lấy thông tin phương tiện thành công!",
            vehicle: {
                vehicleId: vehicle._id,
                licensePlate: vehicle.displayPlate,
                normalizedPlate: vehicle.normalizedPlate,
                vehicleType: vehicle.vehicleType,
                violationCount: vehicle.violationCount,
                totalFineAmount: vehicle.totalFineAmount,
                lastViolationAt: vehicle.lastViolationAt
            },
            totalViolations: violations.length,
            violations: violationHistory
        });

    } catch (error) {
        console.error("Lỗi tra cứu phương tiện:", error);

        return res.status(500).json({
            message: "Lỗi server khi tra cứu phương tiện!",
            error: error.message
        });
    }
});

module.exports = router;
