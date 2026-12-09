// server/routes/students.js
const express = require('express');
const router = express.Router();
const studentModel = require('../models/studentModel');
const userModel = require('../models/userModel');
const authMiddleware = require('../utils/authMiddleware');
const { requireAnyRole } = require('../utils/authzMiddleware');

router.use(authMiddleware);

/**
 * Check if a discord username is present in any guild the bot is in.
 * Returns true if found (student is in the server), false otherwise.
 */
async function checkDiscordMembership(discordClient, discordUsername) {
    if (!discordUsername || !discordClient || !discordClient.isReady()) return false;
    try {
        const name = discordUsername.toLowerCase();
        for (const guild of discordClient.guilds.cache.values()) {
            const results = await guild.members.search({ query: discordUsername, limit: 10 }).catch(() => []);
            const found = results.find(m =>
                m.user.username.toLowerCase() === name ||
                m.user.tag?.toLowerCase() === name ||
                m.user.globalName?.toLowerCase() === name
            );
            if (found) return true;
        }
    } catch (e) {
        console.error(`[Discord] Membership check failed for ${discordUsername}:`, e.message);
    }
    return false;
}

/**
 * @swagger
 * tags:
 *   name: Students
 *   description: Student management endpoints
 */

/**
 * @swagger
 * /api/students:
 *   get:
 *     summary: Get all students for the mentor
 *     tags: [Students]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Array of students
 */
// Absence counts across all sessions visible to this mentor — PTO tracking
// for the master roster. Must be registered BEFORE the '/' handler? No — path differs.
router.get('/absence-counts', requireAnyRole('mentor', 'admin'), async (req, res) => {
    try {
        const sessionModel = require('../models/sessionModel');
        const majors = Array.isArray(req.user.majors) ? req.user.majors : (req.user.major ? [req.user.major] : []);
        const sessions = req.user.role === 'admin'
            ? await sessionModel.getSessionsByMentor(req.user.id) // admin: own+shared fallback, good enough for demo scale
            : await sessionModel.getSessionsByMentor(req.user.id, majors);
        const counts = {};
        for (const sess of sessions || []) {
            for (const st of sess.students || []) {
                if (!st.discord) continue;
                if (st.status === 'absent') {
                    const key = st.discord.toLowerCase();
                    counts[key] = (counts[key] || 0) + 1;
                }
            }
        }
        res.json({ counts });
    } catch (err) {
        console.error('[students/absence-counts]', err);
        res.status(500).json({ error: 'Failed to compute absence counts' });
    }
});

router.get('/', requireAnyRole('mentor', 'admin'), async (req, res) => {
    try {
        const students = await studentModel.getStudents(req.user.id);

        // Send response immediately so the page doesn't hang
        res.json(students);

        // Auto-verify anyone who is still unverified but has joined the Discord server in the background
        students.forEach(async (student) => {
            if (student.discord && !student.discord_verified) {
                try {
                    const isInServer = await checkDiscordMembership(req.discordClient, student.discord);
                    if (isInServer) {
                        await studentModel.updateStudent(student.id, { discord_verified: true });
                    }
                } catch (e) {
                    console.error("Auto-verify background update error:", e);
                }
            }
        });
    } catch (err) {
        console.error('[ERROR]', err);
        res.status(500).json({ error: 'Internal server error' });
    }
});

/**
 * @swagger
 * /api/students:
 *   post:
 *     summary: Add a new student
 *     tags: [Students]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name:
 *                 type: string
 *               discord:
 *                 type: string
 *               major:
 *                 type: string
 *     responses:
 *       200:
 *         description: Student added
 */
// POST / — add a single student and auto-verify via Discord bot
router.post('/', requireAnyRole('mentor', 'admin'), async (req, res) => {
    try {
        const { name, discord, major } = req.body;
        if (typeof name !== 'string' || !name.trim()) {
            return res.status(400).json({ error: 'Student name is required' });
        }
        if (name.length > 120) {
            return res.status(400).json({ error: 'Student name must be at most 120 characters' });
        }
        if (discord !== undefined && discord !== null && typeof discord !== 'string') {
            return res.status(400).json({ error: 'discord must be a string' });
        }
        const student = await studentModel.addStudent(req.user.id, name.trim(), (discord || '').trim(), major);

        // Auto-verify: check Discord membership immediately
        if (student && discord) {
            const isInServer = await checkDiscordMembership(req.discordClient, discord);
            if (isInServer && !student.discord_verified) {
                const updated = await studentModel.updateStudent(student.id, { discord_verified: true });
                return res.json(updated);
            }
        }

        res.json(student);
    } catch (err) {
        console.error('[ERROR]', err);
        res.status(500).json({ error: 'Internal server error' });
    }
});

/**
 * @swagger
 * /api/students/bulk:
 *   post:
 *     summary: Add multiple students at once
 *     tags: [Students]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               students:
 *                 type: array
 *                 items:
 *                   type: object
 *     responses:
 *       200:
 *         description: Students added
 */
// POST /bulk — bulk add students and auto-verify via Discord bot
router.post('/bulk', requireAnyRole('mentor', 'admin'), async (req, res) => {
    try {
        const { students } = req.body;
        if (!Array.isArray(students)) {
            return res.status(400).json({ error: 'Data must be an array of students' });
        }
        if (students.length > 500) {
            return res.status(400).json({ error: 'At most 500 students per bulk import' });
        }
        const invalid = students.some(s => !s || typeof s.name !== 'string' || !s.name.trim() || s.name.length > 120);
        if (invalid) {
            return res.status(400).json({ error: 'Every student needs a non-empty name of at most 120 characters' });
        }
        const cleaned = students.map(s => ({ ...s, name: s.name.trim(), discord: (s.discord || '').trim() }));
        const created = await studentModel.bulkAddStudents(req.user.id, cleaned);

        // Auto-verify: check Discord membership for each student (in parallel, max 5 at a time)
        const results = [];
        const batchSize = 5;
        for (let i = 0; i < created.length; i += batchSize) {
            const batch = created.slice(i, i + batchSize);
            const batchResults = await Promise.all(batch.map(async (student) => {
                if (!student.discord) return student;
                const isInServer = await checkDiscordMembership(req.discordClient, student.discord);
                if (isInServer) {
                    return await studentModel.updateStudent(student.id, { discord_verified: true }).catch(() => student);
                }
                return student;
            }));
            results.push(...batchResults);
        }

        res.json(results);
    } catch (err) {
        console.error('[ERROR]', err);
        res.status(500).json({ error: 'Internal server error' });
    }
});

/**
 * @swagger
 * /api/students/{id}:
 *   put:
 *     summary: Update student data
 *     tags: [Students]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *     responses:
 *       200:
 *         description: Student updated
 */
router.put('/:id', requireAnyRole('mentor', 'admin'), async (req, res) => {
    try {
        const allowed = ['name', 'discord', 'major', 'pld_day', 'pld_time'];
        const payload = {};
        for (const key of allowed) {
            if (req.body[key] !== undefined) payload[key] = req.body[key];
        }
        if (Object.keys(payload).length === 0) {
            return res.status(400).json({ error: 'No updatable fields provided' });
        }
        const student = await studentModel.updateStudentOwned(req.params.id, req.user.id, payload);
        if (!student) return res.status(404).json({ error: 'Student not found' });
        res.json(student);
    } catch (err) {
        console.error('[ERROR]', err);
        res.status(500).json({ error: 'Internal server error' });
    }
});

/**
 * @swagger
 * /api/students/all:
 *   delete:
 *     summary: Delete multiple students
 *     tags: [Students]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               ids:
 *                 type: array
 *                 items:
 *                   type: string
 *     responses:
 *       200:
 *         description: Students deleted
 */
router.delete('/all', requireAnyRole('mentor', 'admin'), async (req, res) => {
    try {
        const { ids } = req.body;
        if (!Array.isArray(ids) || ids.length === 0) {
            return res.status(400).json({ error: 'No student IDs provided' });
        }
        await studentModel.deleteAllStudents(ids, req.user.id);
        res.json({ success: true });
    } catch (err) {
        console.error('[ERROR]', err);
        res.status(500).json({ error: 'Internal server error' });
    }
});

/**
 * @swagger
 * /api/students/{id}:
 *   delete:
 *     summary: Delete a specific student
 *     tags: [Students]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Student deleted
 */
router.delete('/:id', requireAnyRole('mentor', 'admin'), async (req, res) => {
    try {
        await studentModel.deleteStudentOwned(req.params.id, req.user.id);
        res.json({ success: true });
    } catch (err) {
        console.error('[ERROR]', err);
        res.status(500).json({ error: 'Internal server error' });
    }
});

module.exports = router;
