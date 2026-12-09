// server/routes/questions.js
const express = require('express');
const router = express.Router();
const questionModel = require('../models/questionModel');
const authMiddleware = require('../utils/authMiddleware');
const { requireAnyRole } = require('../utils/authzMiddleware');

router.use(authMiddleware);

/**
 * @swagger
 * tags:
 *   name: Questions
 *   description: Question set management
 */

/**
 * @swagger
 * /api/questions:
 *   get:
 *     summary: Get user's question sets
 *     tags: [Questions]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Array of question sets
 */
router.get('/', async (req, res) => {
    try {
        const sets = await questionModel.getQuestionSets(req.user.id);
        res.json(sets);
    } catch (err) {
        console.error('[ERROR]', err);
        res.status(500).json({ error: 'Internal server error' });
    }
});

/**
 * @swagger
 * /api/questions:
 *   post:
 *     summary: Create a new question set
 *     tags: [Questions]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               topic:
 *                 type: string
 *               major:
 *                 type: string
 *               questions:
 *                 type: array
 *                 items:
 *                   type: object
 *     responses:
 *       200:
 *         description: Question set created
 */
router.post('/', requireAnyRole('mentor', 'admin'), async (req, res) => {
    try {
        const { topic, questions, major } = req.body;
        if (!topic || !questions || !Array.isArray(questions)) {
            return res.status(400).json({ error: 'Topic and questions array are required' });
        }
        if (typeof topic !== 'string' || topic.length > 200) {
            return res.status(400).json({ error: 'Topic must be a string of at most 200 characters' });
        }
        if (questions.length === 0) {
            return res.status(400).json({ error: 'At least one question is required' });
        }
        const hasEmpty = questions.some(item => {
            const text = typeof item === 'string' ? item : (item && item.text);
            return typeof text !== 'string' || !text.trim();
        });
        if (hasEmpty) {
            return res.status(400).json({ error: 'Questions must have non-empty text' });
        }
        const set = await questionModel.addQuestionSet(req.user.id, topic.trim(), questions, major);
        res.json(set);
    } catch (err) {
        console.error('[ERROR]', err);
        res.status(500).json({ error: 'Internal server error' });
    }
});

/**
 * @swagger
 * /api/questions/{id}:
 *   put:
 *     summary: Update a question set
 *     tags: [Questions]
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
 *             properties:
 *               topic:
 *                 type: string
 *               major:
 *                 type: string
 *               questions:
 *                 type: array
 *     responses:
 *       200:
 *         description: Question set updated
 */
router.put('/:id', requireAnyRole('mentor', 'admin'), async (req, res) => {
    try {
        const set = await questionModel.updateQuestionSet(req.params.id, req.user.id, req.body);
        if (!set) return res.status(404).json({ error: 'Question set not found' });
        res.json(set);
    } catch (err) {
        console.error('[ERROR]', err);
        res.status(500).json({ error: 'Internal server error' });
    }
});

/**
 * @swagger
 * /api/questions/{id}/share:
 *   put:
 *     summary: Share a question set with mentors
 *     tags: [Questions]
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
 *             properties:
 *               targetMentorIds:
 *                 type: array
 *                 items:
 *                   type: string
 *     responses:
 *       200:
 *         description: Question set shared
 */
router.put('/:id/share', requireAnyRole('mentor', 'admin'), async (req, res) => {
    try {
        const { targetMentorIds } = req.body;
        if (!Array.isArray(targetMentorIds)) {
            return res.status(400).json({ error: 'targetMentorIds must be an array' });
        }
        const set = await questionModel.shareQuestionSet(req.params.id, req.user.id, targetMentorIds);
        res.json(set);
    } catch (err) {
        console.error('[ERROR]', err);
        res.status(500).json({ error: 'Internal server error' });
    }
});

/**
 * @swagger
 * /api/questions/all:
 *   delete:
 *     summary: Delete all question sets for the user
 *     tags: [Questions]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: All sets deleted
 */
router.delete('/all', requireAnyRole('mentor', 'admin'), async (req, res) => {
    try {
        await questionModel.deleteAllQuestionSets(req.user.id);
        res.json({ success: true });
    } catch (err) {
        console.error('[ERROR]', err);
        res.status(500).json({ error: 'Internal server error' });
    }
});

/**
 * @swagger
 * /api/questions/{id}:
 *   delete:
 *     summary: Delete a specific question set
 *     tags: [Questions]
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
 *         description: Question set deleted
 */
router.delete('/:id', requireAnyRole('mentor', 'admin'), async (req, res) => {
    try {
        const deleted = await questionModel.deleteQuestionSet(req.params.id, req.user.id);
        if (!deleted) return res.status(404).json({ error: 'Question set not found' });
        res.json({ success: true });
    } catch (err) {
        console.error('[ERROR]', err);
        res.status(500).json({ error: 'Internal server error' });
    }
});

module.exports = router;
