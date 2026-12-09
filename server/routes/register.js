const express = require("express");
const router = express.Router();
const generateCode = require("../utils/generateCode");
const verifications = require("../utils/verificationStore");
const { findUserByDiscordId } = require('../models/userModel');
const { rateLimit } = require('express-rate-limit');

// These endpoints trigger Discord DMs through the bot — without throttling
// they are a free spam relay.
const dmLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 15,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: 'Too many requests. Please try again later.'
});

/**
 * @swagger
 * tags:
 *   name: Register
 *   description: Discord registration endpoints
 */

/**
 * @swagger
 * /register:
 *   post:
 *     summary: Request Discord verification code
 *     tags: [Register]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               discordUsername:
 *                 type: string
 *     responses:
 *       200:
 *         description: Code sent to Discord
 */
router.post("/", dmLimiter, async (req, res) => {
    const { discordUsername } = req.body;
    if (!discordUsername) return res.status(400).send("Discord username required");

    const existingDiscord = await findUserByDiscordId(discordUsername);
    if (existingDiscord) return res.status(400).send("This Discord account is already registered.");

    const code = generateCode();
    const expiresAt = Date.now() + 5 * 60 * 1000; // 5 minutes

    verifications[discordUsername] = { code, expiresAt };

    // Demo mode: no Discord bot exists — hand the code back in the response
    // so demo visitors can experience the full registration flow.
    if (process.env.PLD_DEMO_MODE === '1') {
        return res.json({ message: `[DEMO] Verification "sent" — use the code shown`, demoCode: code });
    }

    // Send DM using the Discord bot
    try {
        // Fetch all users from the guild and find by username
        const client = req.discordClient;
        if (!client || !client.isReady()) {
            return res.status(500).send("The Discord bot is currently offline. Please check your DISCORD_TOKEN configuration.");
        }

        const guildId = process.env.DISCORD_GUILD_ID;
        const guild = client.guilds.cache.get(guildId);
        let targetUser = null;

        if (guild) {
            try {
                const members = await guild.members.fetch({ query: discordUsername, limit: 10 });
                const member = members.find(m =>
                    m.user.username.toLowerCase() === discordUsername.toLowerCase() ||
                    (m.user.tag && m.user.tag.toLowerCase() === discordUsername.toLowerCase())
                );

                if (member) {
                    targetUser = member.user;
                }
            } catch (err) {
                console.error('Member fetch error:', err);
            }
        }

        if (!targetUser) {
            return res.status(404).send("Discord user not found. Make sure the username is correct and the bot is in a server with this user.");
        }

        await targetUser.send(`Your verification code is: **${code}**`);
        res.send("✅ Verification code sent via Discord DM!");
    } catch (err) {
        console.error(err);
        res.status(500).send("Failed to send DM. Make sure the user allows DMs from this bot.");
    }
});

module.exports = router;
