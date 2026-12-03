
const mongoose = require("mongoose");

// Khai báo cấu trúc User
const userSchema = new mongoose.Schema({

    fullName: {
        type: String,
        required: true,
        trim: true
    },

    email: {
        type: String,
        required: true,
        unique: true,
        lowercase: true,
        trim: true
    },

    password: {
        type: String,
        required: true
    },

    createdAt: {
        type: Date,
        default: Date.now
    }

});

// Tạo Model User
const User = mongoose.model("User", userSchema);

// Xuất Model
module.exports = User;
