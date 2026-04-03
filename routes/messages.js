var express = require("express");
var router = express.Router();
let { checkLogin } = require('../utils/authHandler');
let messageModel = require('../schemas/messages');
const multer = require('multer');
const path = require('path');

let storageSetting = multer.diskStorage({
    destination: function (req, file, cb) {
        cb(null, "uploads/")
    },
    filename: function (req, file, cb) {
        let ext = path.extname(file.originalname)
        let name = Date.now() + "-" + Math.round(Math.random() * 2000_000_000) + ext;
        cb(null, name)
    }
});
const upload = multer({ storage: storageSetting });

// GET "/" - lấy message cuối cùng của mỗi user mà user hiện tại nhắn tin hoặc user khác nhắn cho user hiện tại
router.get("/", checkLogin, async function (req, res, next) {
    try {
        let currentUserId = req.user._id;

        // Aggregation to find the last message with each user
        let messages = await messageModel.aggregate([
            {
                $match: {
                    $or: [
                        { from: currentUserId },
                        { to: currentUserId }
                    ]
                }
            },
            {
                $sort: { createdAt: -1 } // sort newest first
            },
            {
                $group: {
                    _id: {
                        $cond: {
                            if: { $eq: ['$from', currentUserId] },
                            then: '$to',
                            else: '$from'
                        }
                    },
                    lastMessage: { $first: '$$ROOT' }
                }
            },
            {
                $lookup: {
                    from: "users",
                    localField: "_id",
                    foreignField: "_id",
                    as: "contactUser"
                }
            },
            {
                $unwind: "$contactUser"
            },
            {
                $project: {
                    contactUser: {
                        _id: 1,
                        username: 1,
                        avatarUrl: 1,
                        email: 1
                    },
                    lastMessage: 1
                }
            }
        ]);

        res.status(200).send(messages);
    } catch (error) {
        res.status(400).send({ message: error.message });
    }
});

// GET "/:userID" - lấy toàn bộ message from: user hiện tại tới userID và ngược lại
router.get("/:userID", checkLogin, async function (req, res, next) {
    try {
        let currentUserId = req.user._id;
        let targetUserId = req.params.userID;

        let messages = await messageModel.find({
            $or: [
                { from: currentUserId, to: targetUserId },
                { from: targetUserId, to: currentUserId }
            ]
        }).sort({ createdAt: 1 })
          .populate('from to', 'username email avatarUrl');

        res.status(200).send(messages);
    } catch (error) {
        res.status(400).send({ message: error.message });
    }
});

// POST "/" - post nội dung
router.post("/", checkLogin, upload.single('file'), async function (req, res, next) {
    try {
        let currentUserId = req.user._id;
        let targetUserId = req.body.to;

        if (!targetUserId) {
            return res.status(400).send({ message: "Thiếu thông tin người nhận (to)" });
        }

        let type = 'text';
        let textContent = req.body.text || '';

        // Nếu có file đính kèm
        if (req.file) {
            type = 'file';
            textContent = req.file.path.replace(/\\/g, '/'); // Lưu đường dẫn tới file
        } else if (!textContent) {
            return res.status(400).send({ message: "Nội dung tin nhắn không được để trống" });
        }

        let newMessage = new messageModel({
            from: currentUserId,
            to: targetUserId,
            messageContent: {
                type: type,
                text: textContent
            }
        });

        await newMessage.save();
        
        let savedMessage = await messageModel.findById(newMessage._id).populate('from to', 'username avatarUrl');

        res.status(201).send(savedMessage);
    } catch (error) {
        res.status(400).send({ message: error.message });
    }
});

module.exports = router;
