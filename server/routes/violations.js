
const express = require("express");
const router = express.Router();

const mongoose = require("mongoose");

const Violation = require("../models/Violation");
const VideoSession = require("../models/VideoSession");
const authMiddleware = require("../middleware/authMiddleware");

const FineRule = require("../models/FineRule");
const Vehicle = require("../models/Vehicle");


// ==========================================
// HÀM ĐỌC SỐ TIỀN BẰNG CHỮ TIẾNG VIỆT
// ==========================================

function numberToVietnameseWords(number) {
    if (!Number.isFinite(Number(number)) || Number(number) < 0) {
        return "Không xác định";
    }

    number = Math.round(Number(number));

    if (number === 0) {
        return "Không đồng chẵn";
    }

    const ones = [
        "không", "một", "hai", "ba", "bốn",
        "năm", "sáu", "bảy", "tám", "chín"
    ];

    function readThreeDigits(num, full = false) {
        const hundred = Math.floor(num / 100);
        const ten = Math.floor((num % 100) / 10);
        const unit = num % 10;

        let result = "";

        if (hundred > 0 || full) {
            result += ones[hundred] + " trăm ";
        }

        if (ten === 0) {
            if (unit > 0) {
                if (hundred > 0 || full) {
                    result += "lẻ ";
                }

                result += ones[unit];
            }
        } else if (ten === 1) {
            result += "mười ";

            if (unit === 5) {
                result += "lăm";
            } else if (unit > 0) {
                result += ones[unit];
            }
        } else {
            result += ones[ten] + " mươi ";

            if (unit === 1) {
                result += "mốt";
            } else if (unit === 5) {
                result += "lăm";
            } else if (unit > 0) {
                result += ones[unit];
            }
        }

        return result.trim();
    }

    const units = [
        "", "nghìn", "triệu", "tỷ",
        "nghìn tỷ", "triệu tỷ"
    ];

    const groups = [];
    let remaining = number;

    while (remaining > 0) {
        groups.push(remaining % 1000);
        remaining = Math.floor(remaining / 1000);
    }

    let parts = [];

    for (let i = groups.length - 1; i >= 0; i--) {
        if (groups[i] === 0) continue;

        const words = readThreeDigits(
            groups[i],
            parts.length > 0 && groups[i] < 100
        );

        parts.push(words + (units[i] ? " " + units[i] : ""));
    }

    let result = parts.join(" ") + " đồng chẵn";

    return result.charAt(0).toUpperCase() + result.slice(1);
}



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
            cropImageUrl,
            licensePlate,
            plateImageUrl
        } = req.body;

        // 1. Kiểm tra dữ liệu đầu vào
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

        if (!mongoose.Types.ObjectId.isValid(sessionId)) {
            return res.status(400).json({
                message: "sessionId không hợp lệ!"
            });
        }

        const allowedVehicleTypes = [
            "motorbike", "car", "truck", "bus"
        ];

        const allowedViolationTypes = [
            "RED_LIGHT", "WRONG_LANE", "WRONG_WAY", "SPEEDING"
        ];

        // Chuẩn hóa loại xe
        const normalizedVehicleType =
            vehicleType.toLowerCase() === "motorcycle"
                ? "motorbike"
                : vehicleType.toLowerCase();

        if (!allowedVehicleTypes.includes(normalizedVehicleType)) {
            return res.status(400).json({
                message: "Loại phương tiện không hợp lệ!"
            });
        }

        if (!allowedViolationTypes.includes(violationType)) {
            return res.status(400).json({
                message: "Loại vi phạm không hợp lệ!"
            });
        }

        // 2. Tìm phiên video
        const session = await VideoSession.findById(sessionId);

        if (!session) {
            return res.status(404).json({
                message: "Không tìm thấy VideoSession!"
            });
        }

        
        // 3. Chuẩn hóa biển số
        const displayPlate = licensePlate
            ? licensePlate.trim().toUpperCase()
            : "UNKNOWN";

        const normalizedPlate = displayPlate === "UNKNOWN"
            ? "UNKNOWN"
            : displayPlate.replace(/[^A-Z0-9]/g, "") || "UNKNOWN";

        const hasValidPlate = normalizedPlate !== "UNKNOWN";


        // 4. Tra cứu mức phạt
        const fineRule = await FineRule.findOne({
            violationType,
            vehicleType: normalizedVehicleType
        });

        if (!fineRule) {
            return res.status(404).json({
                message: "Không tìm thấy quy định mức phạt!"
            });
        }

        const fineAmount = fineRule.defaultFine;

        // 5. Tạo hoặc cập nhật hồ sơ xe
        let vehicle = null;

        if (hasValidPlate) {
            vehicle = await Vehicle.findOneAndUpdate(
                {
                    userId: session.userId,
                    normalizedPlate
                },
                {
                    $set: {
                        displayPlate,
                        vehicleType: normalizedVehicleType
                    },
                    $setOnInsert: {
                        violationCount: 0,
                        totalFineAmount: 0
                    }
                },
                {
                    returnDocument: "after",
                    upsert: true,
                    setDefaultsOnInsert: true
                }   
            );
        }

        // 6. Tạo bản ghi vi phạm
        const newViolation = new Violation({
            userId: session.userId,
            sessionId: session._id,
            trackId,
            vehicleId: vehicle ? vehicle._id : null,
            vehicleType: normalizedVehicleType,
            violationType,
            licensePlate: displayPlate,
            normalizedPlate: normalizedPlate,
            plateImageUrl: plateImageUrl || null,
            timestampInVideo,
            fullImageUrl,
            cropImageUrl,
            fineAmount,
            decreeClause: fineRule.decreeClause,
            status: "PENDING"
        });

        await newViolation.save();

        // 7. Cập nhật thống kê xe
        if (vehicle) {
            const stats = await Violation.aggregate([
                {
                    $match: {
                        vehicleId: vehicle._id,
                        status: { $ne: "REJECTED" }
                    }
                },
                {
                    $group: {
                        _id: null,
                        count: { $sum: 1 },
                        totalFine: { $sum: "$fineAmount" },
                        lastViolationAt: { $max: "$createdAt" }
                    }
                }
            ]);

            if (stats.length > 0) {
                vehicle.violationCount = stats[0].count;
                vehicle.totalFineAmount = stats[0].totalFine || 0;
                vehicle.lastViolationAt = stats[0].lastViolationAt;
                await vehicle.save();
            }
        }

        // 8. Gửi thông báo real-time
        const io = req.app.get("io");

        if (io) {
            io.to(session.userId.toString()).emit(
                "new_violation",
                {
                    ...newViolation.toObject(),
                    violationCount: vehicle
                        ? vehicle.violationCount
                        : null
                }
            );
        }

        return res.status(201).json({
            message: "Đã lưu vi phạm và cập nhật hồ sơ xe!",
            violation: newViolation,
            vehicle: vehicle
        });

    } catch (error) {
        console.error("Create Violation Error:", error.stack || error);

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


// ==========================================
// GET /api/violations/bundles
// Gom nhóm nhiều vi phạm của cùng một xe
// CÓ sử dụng authMiddleware
// ==========================================

router.get("/bundles", authMiddleware, async (req, res) => {
    try {
        const bundles = await Violation.aggregate([
            // 1. Chỉ lấy vi phạm của user đang đăng nhập
            {
                $match: {
                    userId: new mongoose.Types.ObjectId(req.userId)
                }
            },

            // 2. Sắp xếp vi phạm mới nhất trước
            {
                $sort: {
                    createdAt: -1
                }
            },

            // 3. Xác định xe có biển số hay chưa
            {
                $addFields: {
                    hasValidPlate: {
                        $and: [
                            {
                                $ne: [
                                    { $ifNull: ["$normalizedPlate", ""] },
                                    ""
                                ]
                            },
                            {
                                $ne: ["$normalizedPlate", "UNKNOWN"]
                            }
                        ]
                    }
                }
            },

            // 4. Gom nhóm theo sessionId và định danh xe
            {
                $group: {
                    _id: {
                        sessionId: "$sessionId",

                        identityType: {
                            $cond: [
                                "$hasValidPlate",
                                "PLATE",
                                "TRACK"
                            ]
                        },

                        identityValue: {
                            $cond: [
                                "$hasValidPlate",
                                "$normalizedPlate",
                                "$trackId"
                            ]
                        }
                    },

                    // Danh sách vi phạm trong cùng nhóm
                    violations: {
                        $push: "$$ROOT"
                    },

                    // Tổng tiền phạt của nhóm
                    bundleTotalFine: {
                        $sum: {
                            $ifNull: ["$fineAmount", 0]
                        }
                    },

                    // Số lượng vi phạm
                    violationCount: {
                        $sum: 1
                    },

                    // Thông tin xe
                    vehicleType: {
                        $first: "$vehicleType"
                    },

                    vehicleId: {
                        $first: "$vehicleId"
                    },

                    licensePlate: {
                        $first: "$licensePlate"
                    },

                    normalizedPlate: {
                        $first: "$normalizedPlate"
                    },

                    trackId: {
                        $first: "$trackId"
                    },

                    // Thời điểm vi phạm mới nhất
                    latestViolationAt: {
                        $first: "$createdAt"
                    }
                }
            },

            // 5. Định dạng dữ liệu trả về
            {
                $project: {
                    _id: 0,

                    sessionId: "$_id.sessionId",
                    identityType: "$_id.identityType",
                    identityValue: "$_id.identityValue",

                    vehicleId: 1,
                    vehicleType: 1,
                    licensePlate: 1,
                    normalizedPlate: 1,
                    trackId: 1,

                    violationCount: 1,
                    bundleTotalFine: 1,
                    latestViolationAt: 1,

                    violations: 1
                }
            },

            // 6. Nhóm có vi phạm mới nhất đứng trước
            {
                $sort: {
                    latestViolationAt: -1
                }
            }
        ]);

        return res.status(200).json({
            total: bundles.length,
            bundles
        });

    } catch (error) {
        console.error("Get Violation Bundles Error:", error.stack || error);

        return res.status(500).json({
            message: "Lỗi khi lấy danh sách nhóm vi phạm!",
            error: error.message
        });
    }
});



// ==========================================
// GET /api/violations/:id/report
// Lấy dữ liệu báo cáo của một vi phạm
// CÓ sử dụng authMiddleware
// ==========================================

router.get("/:id/report", authMiddleware, async (req, res) => {
    try {
        const { id } = req.params;

        // 1. Kiểm tra ID
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                message: "ID vi phạm không hợp lệ!"
            });
        }

        // 2. Lấy vi phạm thuộc user đang đăng nhập
        const violation = await Violation.findOne({
            _id: id,
            userId: req.userId
        })
            .populate("sessionId", "title createdAt")
            .populate(
                "vehicleId",
                "displayPlate normalizedPlate vehicleType violationCount totalFineAmount lastViolationAt"
            );

        if (!violation) {
            return res.status(404).json({
                message: "Không tìm thấy vi phạm!"
            });
        }

        // 3. Lấy thông tin video
        const session = violation.sessionId;

        // 4. Lấy thông tin phương tiện
        const vehicle = violation.vehicleId;

        // 5. Tiền phạt
        const fineAmount = violation.fineAmount || 0;

        // 6. Tạo dữ liệu báo cáo
        const report = {
            violationId: violation._id,

            session: {
                sessionId: session ? session._id : null,
                sessionTitle: session ? session.title : null,
                roadName: null,
                createdAt: session ? session.createdAt : null
            },

            vehicle: {
                vehicleId: vehicle ? vehicle._id : null,
                licensePlate: violation.licensePlate,
                vehicleType: violation.vehicleType,
                repeatOffenseCount: vehicle
                    ? vehicle.violationCount
                    : 0
            },

            violation: {
                violationType: violation.violationType,
                timestampInVideo: violation.timestampInVideo,
                fullImageUrl: violation.fullImageUrl,
                cropImageUrl: violation.cropImageUrl,
                plateImageUrl: violation.plateImageUrl,
                status: violation.status
            },

            fine: {
                fineAmount,
                fineAmountInWords:
                    numberToVietnameseWords(fineAmount),
                decreeClause: violation.decreeClause
            }
        };

        return res.status(200).json({
            message: "Lấy báo cáo vi phạm thành công!",
            report
        });

    } catch (error) {
        console.error("Get Violation Report Error:", error.stack || error);

        return res.status(500).json({
            message: "Lỗi khi lấy báo cáo vi phạm!",
            error: error.message
        });
    }
});

// ==========================================
// PATCH /api/violations/:id
// Cập nhật biển số và trạng thái vi phạm
// CÓ sử dụng authMiddleware
// ==========================================

// GET /api/violations/bundle-report
// Lấy báo cáo nhóm vi phạm theo biển số trong một video
router.get("/bundle-report", authMiddleware, async (req, res) => {
    try {
        const { sessionId, plate } = req.query;

        // Kiểm tra dữ liệu đầu vào
        if (!sessionId || !plate) {
            return res.status(400).json({
                message: "Vui lòng cung cấp sessionId và plate!"
            });
        }

        if (!mongoose.Types.ObjectId.isValid(sessionId)) {
            return res.status(400).json({
                message: "Session ID không hợp lệ!"
            });
        }

        // Chuẩn hóa biển số
        const normalizedPlate = plate
            .toString()
            .toUpperCase()
            .replace(/[^A-Z0-9]/g, "");

        // Lấy các vi phạm cùng video và cùng biển số
        const violations = await Violation.find({
            userId: req.userId,
            sessionId: sessionId,
            normalizedPlate: normalizedPlate
        })
            .populate("sessionId", "title createdAt")
            .populate(
                "vehicleId",
                "displayPlate normalizedPlate vehicleType violationCount totalFineAmount lastViolationAt"
            )
            .sort({ createdAt: 1 });

        if (violations.length === 0) {
            return res.status(404).json({
                message: "Không tìm thấy vi phạm thuộc nhóm này!"
            });
        }

        const firstViolation = violations[0];
        const session = firstViolation.sessionId;
        const vehicle = firstViolation.vehicleId;

        // Tính tổng tiền phạt
        const bundleTotalFine = violations.reduce(
            (total, item) => total + (Number(item.fineAmount) || 0),
            0
        );

        // Danh sách vi phạm trong báo cáo
        const violationList = violations.map(item => ({
            violationId: item._id,
            trackId: item.trackId,
            violationType: item.violationType,
            timestampInVideo: item.timestampInVideo,
            fullImageUrl: item.fullImageUrl,
            cropImageUrl: item.cropImageUrl,
            plateImageUrl: item.plateImageUrl,
            fineAmount: item.fineAmount || 0,
            fineAmountInWords: numberToVietnameseWords(
                item.fineAmount || 0
            ),
            decreeClause: item.decreeClause,
            status: item.status
        }));

        const report = {
            session: {
                sessionId: session ? session._id : null,
                sessionTitle: session ? session.title : null,
                roadName: null,
                createdAt: session ? session.createdAt : null
            },

            vehicle: {
                vehicleId: vehicle ? vehicle._id : null,
                licensePlate: firstViolation.licensePlate,
                vehicleType: firstViolation.vehicleType,
                repeatOffenseCount: vehicle
                    ? vehicle.violationCount
                    : 0
            },

            totalViolations: violations.length,
            violations: violationList,

            fine: {
                bundleTotalFine,
                bundleTotalFineInWords:
                    numberToVietnameseWords(bundleTotalFine)
            }
        };

        return res.status(200).json({
            message: "Lấy báo cáo nhóm vi phạm thành công!",
            report
        });

    } catch (error) {
        console.error("Lỗi lấy báo cáo nhóm:", error);

        return res.status(500).json({
            message: "Lỗi server khi lấy báo cáo nhóm!",
            error: error.message
        });
    }
});


router.patch("/:id", authMiddleware, async (req, res) => {
    try {
        const { id } = req.params;
        const { licensePlate, status } = req.body;

        // 1. Kiểm tra ID
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                message: "ID vi phạm không hợp lệ!"
            });
        }

        // 2. Kiểm tra dữ liệu cập nhật
        const hasLicensePlate =
            Object.prototype.hasOwnProperty.call(req.body, "licensePlate");

        const hasStatus =
            Object.prototype.hasOwnProperty.call(req.body, "status");

        if (!hasLicensePlate && !hasStatus) {
            return res.status(400).json({
                message: "Không có thông tin cần cập nhật!"
            });
        }

        if (
            hasStatus &&
            !["VERIFIED", "REJECTED"].includes(status)
        ) {
            return res.status(400).json({
                message: "Trạng thái chỉ được là VERIFIED hoặc REJECTED!"
            });
        }

        // 3. Tìm vi phạm thuộc user đang đăng nhập
        const violation = await Violation.findOne({
            _id: id,
            userId: req.userId
        });

        if (!violation) {
            return res.status(404).json({
                message: "Không tìm thấy vi phạm!"
            });
        }

        // Lưu ID hồ sơ xe cũ để cập nhật thống kê
        const oldVehicleId = violation.vehicleId
            ? violation.vehicleId.toString()
            : null;

        // 4. Chuẩn hóa biển số nếu có yêu cầu thay đổi
        let displayPlate = violation.licensePlate;
        let normalizedPlate = violation.normalizedPlate;

        if (hasLicensePlate) {
            displayPlate = licensePlate
                ? String(licensePlate).trim().toUpperCase()
                : "UNKNOWN";

            if (!displayPlate) {
                displayPlate = "UNKNOWN";
            }

            normalizedPlate = displayPlate === "UNKNOWN"
                ? "UNKNOWN"
                : displayPlate.replace(/[^A-Z0-9]/g, "") || "UNKNOWN";

            violation.licensePlate = displayPlate;
            violation.normalizedPlate = normalizedPlate;
        }

        // 5. Cập nhật trạng thái
        if (hasStatus) {
            violation.status = status;
        }

        // 6. Tìm hoặc tạo hồ sơ xe mới
        let newVehicle = null;

        if (
            normalizedPlate &&
            normalizedPlate !== "UNKNOWN" &&
            violation.status !== "REJECTED"
        ) {
            newVehicle = await Vehicle.findOneAndUpdate(
                {
                    userId: violation.userId,
                    normalizedPlate
                },
                {
                    $set: {
                        displayPlate,
                        vehicleType: violation.vehicleType
                    },
                    $setOnInsert: {
                        violationCount: 0,
                        totalFineAmount: 0
                    }
                },
                {
                    returnDocument: "after",
                    upsert: true,
                    setDefaultsOnInsert: true
                }
            );

            violation.vehicleId = newVehicle._id;
        } else {
            violation.vehicleId = null;
        }

        // 7. Lưu thông tin vi phạm
        await violation.save();

        // 8. Cập nhật lại thống kê xe cũ và xe mới
        const vehicleIds = new Set();

        if (oldVehicleId) {
            vehicleIds.add(oldVehicleId);
        }

        if (newVehicle) {
            vehicleIds.add(newVehicle._id.toString());
        }

        for (const vehicleId of vehicleIds) {
            const stats = await Violation.aggregate([
                {
                    $match: {
                        vehicleId: new mongoose.Types.ObjectId(vehicleId),
                        status: { $ne: "REJECTED" }
                    }
                },
                {
                    $group: {
                        _id: null,
                        count: { $sum: 1 },
                        totalFine: { $sum: "$fineAmount" },
                        lastViolationAt: { $max: "$createdAt" }
                    }
                }
            ]);

            if (stats.length > 0 && stats[0].count > 0) {
                await Vehicle.findByIdAndUpdate(vehicleId, {
                    $set: {
                        violationCount: stats[0].count,
                        totalFineAmount: stats[0].totalFine || 0,
                        lastViolationAt: stats[0].lastViolationAt
                    }
                });
            } else {
                // Không còn vi phạm hợp lệ: xóa hồ sơ xe
                await Violation.updateMany(
                    { vehicleId },
                    { $set: { vehicleId: null } }
                );

                await Vehicle.findByIdAndDelete(vehicleId);
            }
        }

        // 9. Lấy lại thông tin xe sau khi cập nhật
        const updatedViolation = await Violation.findById(id);

        const updatedVehicle = updatedViolation.vehicleId
            ? await Vehicle.findById(updatedViolation.vehicleId)
            : null;

        return res.status(200).json({
            message: "Cập nhật vi phạm thành công!",
            violation: updatedViolation,
            vehicle: updatedVehicle
        });

    } catch (error) {
        console.error("Update Violation Error:", error.stack || error);

        return res.status(500).json({
            message: "Lỗi khi cập nhật vi phạm!",
            error: error.message
        });
    }
});


module.exports = router;
