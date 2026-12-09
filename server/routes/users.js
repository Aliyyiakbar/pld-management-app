// server/routes/users.js
const express = require('express');
const router = express.Router();
const userModel = require('../models/userModel');
const authMiddleware = require('../utils/authMiddleware');
const { requireRole } = require('../utils/authzMiddleware');

router.use(authMiddleware);

/**
 * @swagger
 * tags:
 *   name: Users
 *   description: User management
 */

/**
 * @swagger
 * /api/users/mentors:
 *   get:
 *     summary: Get all mentors
 *     tags: [Users]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Array of mentors
 */
router.get('/mentors', async (req, res) => {
    try {
        const mentors = await userModel.getMentors();
        res.json(mentors);
    } catch (err) {
        console.error('[ERROR]', err);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Admin-only routes — strictly enforced.

/**
 * @swagger
 * /api/users/admin:
 *   get:
 *     summary: Get all users (Admin view)
 *     tags: [Users]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Array of all users
 */
router.get('/admin', requireRole('admin'), async (req, res) => {
    try {
        const users = await userModel.getAllUsers();
        // Never leak password hashes, even to admins
        const safeUsers = users.map(({ password, ...user }) => user);
        res.json(safeUsers);
    } catch (err) {
        console.error('[ERROR]', err);
        res.status(500).json({ error: 'Internal server error' });
    }
});

/**
 * @swagger
 * /api/users/admin/{id}:
 *   delete:
 *     summary: Delete user (Admin)
 *     tags: [Users]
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
 *         description: User deleted
 */
router.delete('/admin/:id', requireRole('admin'), async (req, res) => {
    try {
        if (req.params.id === req.user?.id) {
            return res.status(400).json({ error: 'You cannot delete your own admin account' });
        }
        await userModel.deleteUser(req.params.id);
        res.json({ success: true });
    } catch (err) {
        console.error('[ERROR]', err);
        res.status(500).json({ error: 'Internal server error' });
    }
});

module.exports = router;
