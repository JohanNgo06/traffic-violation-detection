
const FineRule = require("../models/FineRule");

// 16 mức phạt mặc định theo Nghị định 168/2024/NĐ-CP
const fineRules = [
  // ================= MOTORBIKE =================
  {
    violationType: "RED_LIGHT",
    vehicleType: "motorbike",
    minFine: 4000000,
    maxFine: 6000000,
    defaultFine: 5000000,
    decreeClause: "Điều 7 khoản 7 điểm c"
  },
  {
    violationType: "WRONG_LANE",
    vehicleType: "motorbike",
    minFine: 600000,
    maxFine: 800000,
    defaultFine: 700000,
    decreeClause: "Điều 7 khoản 3 điểm d"
  },
  {
    violationType: "WRONG_WAY",
    vehicleType: "motorbike",
    minFine: 4000000,
    maxFine: 6000000,
    defaultFine: 5000000,
    decreeClause: "Điều 7 khoản 7 điểm a"
  },
  {
    violationType: "SPEEDING",
    vehicleType: "motorbike",
    minFine: 400000,
    maxFine: 600000,
    defaultFine: 500000,
    decreeClause: "Điều 7 khoản 2 điểm b (vượt 5 đến dưới 10 km/h)"
  },

  // ================= CAR =================
  {
    violationType: "RED_LIGHT",
    vehicleType: "car",
    minFine: 18000000,
    maxFine: 20000000,
    defaultFine: 19000000,
    decreeClause: "Điều 6 khoản 9 điểm b"
  },
  {
    violationType: "WRONG_LANE",
    vehicleType: "car",
    minFine: 4000000,
    maxFine: 6000000,
    defaultFine: 5000000,
    decreeClause: "Điều 6 khoản 5 điểm b"
  },
  {
    violationType: "WRONG_WAY",
    vehicleType: "car",
    minFine: 18000000,
    maxFine: 20000000,
    defaultFine: 19000000,
    decreeClause: "Điều 6 khoản 9 điểm d"
  },
  {
    violationType: "SPEEDING",
    vehicleType: "car",
    minFine: 800000,
    maxFine: 1000000,
    defaultFine: 900000,
    decreeClause: "Điều 6 khoản 3 điểm a (vượt 5 đến dưới 10 km/h)"
  },

  // ================= TRUCK =================
  {
    violationType: "RED_LIGHT",
    vehicleType: "truck",
    minFine: 18000000,
    maxFine: 20000000,
    defaultFine: 19000000,
    decreeClause: "Điều 6 khoản 9 điểm b"
  },
  {
    violationType: "WRONG_LANE",
    vehicleType: "truck",
    minFine: 4000000,
    maxFine: 6000000,
    defaultFine: 5000000,
    decreeClause: "Điều 6 khoản 5 điểm b"
  },
  {
    violationType: "WRONG_WAY",
    vehicleType: "truck",
    minFine: 18000000,
    maxFine: 20000000,
    defaultFine: 19000000,
    decreeClause: "Điều 6 khoản 9 điểm d"
  },
  {
    violationType: "SPEEDING",
    vehicleType: "truck",
    minFine: 800000,
    maxFine: 1000000,
    defaultFine: 900000,
    decreeClause: "Điều 6 khoản 3 điểm a (vượt 5 đến dưới 10 km/h)"
  },

  // ================= BUS =================
  {
    violationType: "RED_LIGHT",
    vehicleType: "bus",
    minFine: 18000000,
    maxFine: 20000000,
    defaultFine: 19000000,
    decreeClause: "Điều 6 khoản 9 điểm b"
  },
  {
    violationType: "WRONG_LANE",
    vehicleType: "bus",
    minFine: 4000000,
    maxFine: 6000000,
    defaultFine: 5000000,
    decreeClause: "Điều 6 khoản 5 điểm b"
  },
  {
    violationType: "WRONG_WAY",
    vehicleType: "bus",
    minFine: 18000000,
    maxFine: 20000000,
    defaultFine: 19000000,
    decreeClause: "Điều 6 khoản 9 điểm d"
  },
  {
    violationType: "SPEEDING",
    vehicleType: "bus",
    minFine: 800000,
    maxFine: 1000000,
    defaultFine: 900000,
    decreeClause: "Điều 6 khoản 3 điểm a (vượt 5 đến dưới 10 km/h)"
  }
];

// Hàm khởi tạo dữ liệu mức phạt
const seedFineRules = async () => {
  try {
    const count = await FineRule.countDocuments();

    if (count > 0) {
      console.log("FineRule already has data. Skip seeding.");
      return;
    }

    await FineRule.insertMany(fineRules);

    console.log("Successfully seeded 16 fine rules!");
  } catch (error) {
    console.error("Error seeding fine rules:", error);
    throw error;
  }
};

module.exports = seedFineRules;
