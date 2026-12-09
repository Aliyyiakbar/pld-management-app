const express = require("express");
const router = express.Router();
const verifications = require("../utils/verificationStore");
const { rateLimit } = require('express-rate-limit');

// Verification codes are short — throttle guessing.
const verifyLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: 'Too many attempts. Please try again later.'
});

/**
 * @swagger
 * tags:
 *   name: Verify
 *   description: Discord verification endpoints
 */

/**
 * @swagger
 * /verify:
 *   post:
 *     summary: Verify Discord code
 *     tags: [Verify]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               discordUsername:
 *                 type: string
 *               code:
 *                 type: string
 *     responses:
 *       200:
 *         description: Verified successfully
 */
router.post("/", verifyLimiter, (req, res) => {
    const { discordUsername, code } = req.body;
    const record = verifications[discordUsername];

    if (!record) return res.status(400).send("No verification request found");
    if (record.expiresAt < Date.now()) return res.status(400).send("Code expired");
    record.attempts = (record.attempts || 0) + 1;
    if (record.attempts > 5) {
        delete verifications[discordUsername];
        return res.status(429).send("Too many invalid attempts. Please request a new code");
    }
    if (record.code.toUpperCase() !== code.toUpperCase())
        return res.status(400).send("Invalid code");

    // Verified successfully
    // Keep a short-lived proof of verification so /api/auth/register can
    // enforce that the Discord account ownership was actually proven.
    verifications[discordUsername] = {
        verified: true,
        expiresAt: Date.now() + 15 * 60 * 1000
    };

    res.send("✅ Discord account verified!");
});

module.exports = router;
