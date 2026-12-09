// server/controllers/adminController.js
const { getAllUsers, deleteUser } = require('../models/userModel');

exports.getUsers = async (req, res) => {
    try {
        const users = await getAllUsers();
        // Remove passwords from response
        const safeUsers = users.map(({ password, ...user }) => user);
        res.json(safeUsers);
    } catch (err) {
        console.error('[ERROR]', err);
        res.status(500).json({ error: 'Internal server error' });
    }
};

exports.removeUser = async (req, res) => {
    try {
        const { id } = req.params;
        if (id === req.user?.id) {
            return res.status(400).json({ error: 'You cannot delete your own admin account' });
        }
        await deleteUser(id);
        res.json({ success: true, message: 'User deleted successfully' });
    } catch (err) {
        console.error('[ERROR]', err);
        res.status(500).json({ error: 'Internal server error' });
    }
};
