
const express = require("express");
const router = express.Router();

const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

const User = require("../models/User");


// ===================================
// API 1: ĐĂNG KÝ TÀI KHOẢN
// POST /api/auth/register
// ===================================

router.post("/register", async (req, res) => {

    try {

        const { fullName, email, password } = req.body;

        // Kiểm tra dữ liệu đầu vào
        if (!fullName || !email || !password) {
            return res.status(400).json({
                message: "Vui lòng nhập đầy đủ thông tin!"
            });
        }

        // Chuẩn hóa email
        const normalizedEmail = email.trim().toLowerCase();

        // Kiểm tra email đã tồn tại
        const existingUser = await User.findOne({
            email: normalizedEmail
        });

        if (existingUser) {
            return res.status(409).json({
                message: "Email đã được sử dụng!"
            });
        }

        // Mã hóa mật khẩu
        const hashedPassword = await bcrypt.hash(password, 10);

        // Tạo tài khoản mới
        const newUser = await User.create({
            fullName: fullName.trim(),
            email: normalizedEmail,
            password: hashedPassword
        });

        // Trả kết quả
        return res.status(201).json({
            message: "Đăng ký thành công!",

            user: {
                id: newUser._id,
                fullName: newUser.fullName,
                email: newUser.email
            }
        });

    } catch (error) {

        console.error("Lỗi đăng ký:", error);

        return res.status(500).json({
            message: "Lỗi server khi đăng ký!"
        });

    }

});


// ===================================
// API 2: ĐĂNG NHẬP
// POST /api/auth/login
// ===================================

router.post("/login", async (req, res) => {

    try {

        const { email, password } = req.body;

        // Kiểm tra dữ liệu
        if (!email || !password) {
            return res.status(400).json({
                message: "Vui lòng nhập email và mật khẩu!"
            });
        }

        // Tìm tài khoản
        const normalizedEmail = email.trim().toLowerCase();

        const user = await User.findOne({
            email: normalizedEmail
        });

        if (!user) {
            return res.status(401).json({
                message: "Email hoặc mật khẩu không chính xác!"
            });
        }

        // Kiểm tra mật khẩu
        const isMatch = await bcrypt.compare(
            password,
            user.password
        );

        if (!isMatch) {
            return res.status(401).json({
                message: "Email hoặc mật khẩu không chính xác!"
            });
        }

        // Tạo JWT Token
        const token = jwt.sign(
            {
                userId: user._id
            },
            process.env.JWT_SECRET,
            {
                expiresIn: "1d"
            }
        );

        // Trả kết quả đăng nhập
        return res.status(200).json({

            message: "Đăng nhập thành công!",

            token,

            user: {
                id: user._id,
                fullName: user.fullName,
                email: user.email
            }

        });

    } catch (error) {

        console.error("Lỗi đăng nhập:", error);

        return res.status(500).json({
            message: "Lỗi server khi đăng nhập!"
        });

    }

});


// Xuất router
module.exports = router;
