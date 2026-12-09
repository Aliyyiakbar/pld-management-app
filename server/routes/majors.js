// server/routes/majors.js
const express = require('express');
const router = express.Router();
const majorModel = require('../models/majorModel');
const authMiddleware = require('../utils/authMiddleware');
const { requireAnyRole } = require('../utils/authzMiddleware');

/**
 * @swagger
 * tags:
 *   name: Majors
 *   description: Major operations
 */

/**
 * @swagger
 * /api/majors:
 *   get:
 *     summary: Get all majors
 *     tags: [Majors]
 *     responses:
 *       200:
 *         description: Array of majors
 */
router.get('/', async (req, res) => {
    try {
        const majors = await majorModel.getMajors();
        res.json(majors);
    } catch (err) {
        console.error('[ERROR]', err);
        res.status(500).json({ error: 'Internal server error' });
    }
});

/**
 * @swagger
 * /api/majors:
 *   post:
 *     summary: Add a new major
 *     tags: [Majors]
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
 *     responses:
 *       200:
 *         description: Major added
 */
router.post('/', authMiddleware, requireAnyRole('mentor', 'admin'), async (req, res) => {
    try {
        const { name } = req.body;
        if (!name) return res.status(400).json({ error: 'Major name is required' });
        if (typeof name !== 'string' || !name.trim() || name.length > 100) {
            return res.status(400).json({ error: 'Major name must be a non-empty string of at most 100 characters' });
        }

        const existing = await majorModel.getMajors();
        if (existing.some(m => (m.name || '').trim().toLowerCase() === name.trim().toLowerCase())) {
            return res.status(409).json({ error: 'A major with this name already exists' });
        }

        const major = await majorModel.addMajor(name);
        res.json(major);
    } catch (err) {
        console.error('[ERROR]', err);
        res.status(500).json({ error: 'Internal server error' });
    }
});

/**
 * @swagger
 * /api/majors/{id}:
 *   delete:
 *     summary: Delete a major
 *     tags: [Majors]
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
 *         description: Major deleted
 */
router.delete('/:id', authMiddleware, requireAnyRole('mentor', 'admin'), async (req, res) => {
    try {
        await majorModel.deleteMajor(req.params.id);
        res.json({ success: true });
    } catch (err) {
        console.error('[ERROR]', err);
        res.status(500).json({ error: 'Internal server error' });
    }
});

module.exports = router;
