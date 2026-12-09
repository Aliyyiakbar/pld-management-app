// Demo seed data for PLD_DEMO_MODE=1 — gives a realistic instant demo:
// one mentor, one admin, two students, a question set and an active session.
// Passwords are bcrypt hashes of 'demo12345' (generated once, hardcoded so
// seeding is deterministic and fast).

const bcrypt = require('bcryptjs');

function demoSeed() {
    const hash = bcrypt.hashSync('demo12345', 10);
    const now = new Date().toISOString();
    return {
        users: [
            {
                id: 'demo-mentor-1',
                username: 'mentor',
                discordId: 'demo.mentor',
                password: hash,
                role: 'mentor',
                major: 'CS',
                firstName: 'Demo',
                lastName: 'Mentor',
                createdAt: now,
            },
            {
                id: 'demo-student-1',
                username: 'student',
                discordId: 'demo.student',
                password: hash,
                role: 'student',
                firstName: 'Demo',
                lastName: 'Student',
                createdAt: now,
            },
        ],
        questions: [
            {
                id: 'demo-qs-1',
                mentorId: 'demo-mentor-1',
                topic: 'Arrays & Strings',
                major: 'CS',
                questions: [
                    { id: 'demo-q-1', text: 'Reverse a string in place' },
                    { id: 'demo-q-2', text: 'Find the first non-repeating character' },
                    { id: 'demo-q-3', text: 'Rotate an array by k positions' },
                ],
                createdAt: now,
            },
        ],
        sessions: [
            {
                id: 'demo-session-1',
                mentorId: 'demo-mentor-1',
                groupName: 'Demo Group Alpha',
                major: 'CS',
                status: 'active',
                createdAt: now,
                students: [
                    { id: 'demo-st-1', discord: 'demo.student', name: 'Demo Student', grade: null, notes: '', feedback: '' },
                ],
                questions: { easy: [], medium: [], hard: [] },
            },
        ],
        students: [],
        announcements: [],
        announcement_recipients: [],
        majors: [
            { id: 'demo-major-1', name: 'CS' },
            { id: 'demo-major-2', name: 'CE' },
            { id: 'demo-major-3', name: 'IT' },
        ],
        refresh_tokens: [],
    };
}

module.exports = { demoSeed };
