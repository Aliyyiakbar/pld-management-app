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
                major: 'CS',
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
            {
                id: 'demo-qs-2',
                mentorId: 'demo-mentor-1',
                topic: 'Two Pointers',
                major: 'CS',
                questions: [
                    { id: 'demo-q-4', text: 'Pair with target sum in a sorted array' },
                    { id: 'demo-q-5', text: 'Remove duplicates from a sorted array in place' },
                    { id: 'demo-q-6', text: 'Container with most water — explain the greedy choice' },
                ],
                createdAt: now,
            },
            {
                id: 'demo-qs-3',
                mentorId: 'demo-mentor-1',
                topic: 'Graph traversal',
                major: 'CS',
                questions: [
                    { id: 'demo-q-7', text: 'BFS shortest path in an unweighted grid' },
                    { id: 'demo-q-8', text: 'Detect a cycle in a directed graph' },
                    { id: 'demo-q-9', text: 'Number of islands — iterative DFS without recursion' },
                ],
                createdAt: now,
            },
        ],
        sessions: [
            {
                id: 'demo-session-done-1',
                scheduled_date: new Date(Date.now() - 21 * 86400000).toISOString(),
                mentorId: 'demo-mentor-1',
                groupName: 'Demo Group Alpha',
                major: 'CS',
                status: 'completed',
                createdAt: new Date(Date.now() - 21 * 86400000).toISOString(),
                students: [
                    { id: 'demo-student-1', discord: 'demo.student', name: 'Demo Student', grade: 4, result: 'pass' },
                    { id: 'ds1-b', discord: 'tural.demo', name: 'Tural Mammadov', grade: 3, result: 'pass' },
                    { id: 'ds1-c', discord: 'leyla.demo', name: 'Leyla Huseynova', grade: 4, result: 'pass' },
                ],
                questions: { easy: [], medium: [], hard: [] },
            },
            {
                id: 'demo-session-done-2',
                scheduled_date: new Date(Date.now() - 14 * 86400000).toISOString(),
                mentorId: 'demo-mentor-1',
                groupName: 'Demo Group Alpha',
                major: 'CS',
                status: 'completed',
                createdAt: new Date(Date.now() - 14 * 86400000).toISOString(),
                students: [
                    { id: 'demo-student-1', discord: 'demo.student', name: 'Demo Student', grade: 5, result: 'pass' },
                    { id: 'ds2-b', discord: 'tural.demo', name: 'Tural Mammadov', grade: 3, result: 'pass' },
                    { id: 'ds2-c', discord: 'leyla.demo', name: 'Leyla Huseynova', grade: 5, result: 'pass' },
                ],
                questions: { easy: [], medium: [], hard: [] },
            },
            {
                id: 'demo-session-done-3',
                scheduled_date: new Date(Date.now() - 7 * 86400000).toISOString(),
                mentorId: 'demo-mentor-1',
                groupName: 'Demo Group Alpha',
                major: 'CS',
                status: 'completed',
                createdAt: new Date(Date.now() - 7 * 86400000).toISOString(),
                students: [
                    { id: 'demo-student-1', discord: 'demo.student', name: 'Demo Student', grade: 4, result: 'pass' },
                    { id: 'ds3-b', discord: 'tural.demo', name: 'Tural Mammadov', grade: 4, result: 'pass' },
                    { id: 'ds3-c', discord: 'leyla.demo', name: 'Leyla Huseynova', grade: 5, result: 'pass' },
                    { id: 'ds3-d', discord: 'rauf.demo', name: 'Rauf Aliyev', grade: 2, result: 'fail' },
                ],
                questions: { easy: [], medium: [], hard: [] },
            },
            {
                id: 'demo-session-1',
                scheduled_date: new Date(Date.now() + 2 * 3600000).toISOString(),
                mentorId: 'demo-mentor-1',
                groupName: 'Demo Group Alpha',
                major: 'CS',
                status: 'active',
                createdAt: now,
                students: [
                    { id: 'demo-st-1', discord: 'demo.student', name: 'Demo Student', grade: 4, notes: 'Good progress on arrays', feedback: 'Solid session — work on edge cases.', result: 'pass', answeredQuestions: 2, incorrectQuestions: 1 },
                    { id: 'demo-st-2', discord: 'aysel.demo', name: 'Aysel Karimova', grade: 5, notes: '', feedback: 'Excellent problem decomposition.', result: 'pass', answeredQuestions: 3, incorrectQuestions: 0 },
                    { id: 'demo-st-3', discord: 'tural.demo', name: 'Tural Mammadov', grade: 3, notes: '', feedback: 'Review two-pointer technique.', result: 'pass', answeredQuestions: 2, incorrectQuestions: 1 },
                ],
                questions: { easy: [], medium: [], hard: [] },
            },
            {
                id: 'demo-workshop-1',
                mentorId: 'demo-mentor-1',
                groupName: '[WORKSHOP] Two Pointers Deep Dive',
                major: 'CS',
                status: 'active',
                createdAt: new Date(Date.now() - 3600000).toISOString(),
                scheduled_date: new Date(Date.now() + 86400000).toISOString(),
                students: [
                    { id: 'demo-student-1', discord: 'demo.student', name: 'Demo Student', grade: null, canEdit: true, submissions: [] },
                    { id: 'demo-ws-2', discord: 'aysel.demo', name: 'Aysel Karimova', grade: null, canEdit: true, submissions: [] },
                    { id: 'demo-ws-3', discord: 'tural.demo', name: 'Tural Mammadov', grade: null, canEdit: false, submissions: [] },
                ],
                questions: {
                    easy: [{ id: 'wq-1', text: 'Pair with target sum in sorted array' }],
                    medium: [{ id: 'wq-2', text: 'Container with most water' }],
                    hard: [{ id: 'wq-3', text: 'Trapping rain water' }],
                },
                workshop_data: {
                    code: '# Pair with target sum — sorted array\n# two pointers: l=0, r=len-1\n\ndef pair_with_sum(arr, target):\n    l, r = 0, len(arr) - 1\n    while l < r:\n        s = arr[l] + arr[r]\n        if s == target:\n            return (arr[l], arr[r])\n        if s < target:\n            l += 1\n        else:\n            r -= 1\n    return None\n\nprint(pair_with_sum([1, 2, 4, 7, 11], 9))\n',
                    language: 'python',
                    updatedAt: new Date().toISOString(),
                    updatedBy: 'demo-mentor-1',
                    questionIndex: 0,
                },
            },
        ],
        students: [
            { id: 'roster-0', mentorId: 'demo-mentor-1', name: 'Demo Student', discord: 'demo.student', major: 'CS', grade: 4, notes: 'The demo account — log in as student to see this view', createdAt: now },
            { id: 'roster-1', mentorId: 'demo-mentor-1', name: 'Aysel Karimova', discord: 'aysel.demo', major: 'CS', grade: 4, notes: 'Strong in graphs', createdAt: now },
            { id: 'roster-2', mentorId: 'demo-mentor-1', name: 'Tural Mammadov', discord: 'tural.demo', major: 'CS', grade: 3, notes: 'Needs practice with DP', createdAt: now },
            { id: 'roster-3', mentorId: 'demo-mentor-1', name: 'Leyla Huseynova', discord: 'leyla.demo', major: 'CS', grade: 5, notes: 'Consistent top performer', createdAt: now },
            { id: 'roster-4', mentorId: 'demo-mentor-1', name: 'Rauf Aliyev', discord: 'rauf.demo', major: 'CS', grade: 2, notes: 'Missed last two sessions', createdAt: now },
        ],
        announcements: [
            {
                id: 'demo-ann-1',
                mentor_id: 'demo-mentor-1',
                mentor_name: 'Demo Mentor',
                title: 'Welcome to the PLD demo',
                message: 'This instance runs fully in memory — every restart resets the data. Look around: sessions, workshops, SmartMic, leaderboards.',
                target: 'all',
                createdAt: new Date(Date.now() - 86400000).toISOString(),
            },
            {
                id: 'demo-ann-2',
                mentor_id: 'demo-mentor-1',
                mentor_name: 'Demo Mentor',
                title: 'PASHA Hackathon 6.0 registration',
                message: 'Squads of 3-4. Register by Friday — VRS points count double at majors.',
                target: 'all',
                createdAt: new Date(Date.now() - 3600000).toISOString(),
            },
        ],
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
