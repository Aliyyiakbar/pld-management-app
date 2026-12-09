// server/models/studentModel.js
const { supabase } = require('./db');
const { randomUUID: uuidv4 } = require('crypto');

async function getStudents(mentorId) {
    const [studentsResult, mentorsResult] = await Promise.all([
        supabase.from('students').select('*'),
        supabase.from('users').select('discordId').eq('role', 'mentor')
    ]);
    if (studentsResult.error) console.error("Error getting students:", studentsResult.error);
    if (mentorsResult.error) console.error("Error getting mentors for filter:", mentorsResult.error);

    const mentorDiscords = new Set(
        (mentorsResult.data || []).map(m => m.discordId?.toLowerCase().trim()).filter(Boolean)
    );

    // Exclude any student entry whose discord matches a mentor account
    return (studentsResult.data || []).filter(s =>
        !s.discord || !mentorDiscords.has(s.discord.toLowerCase().trim())
    );
}

async function addStudent(mentorId, name, discord, major) {
    if (discord) {
        // Check globally — discord must be unique across all mentors
        const { data: exists } = await supabase.from('students').select('*').eq('discord', discord).maybeSingle();
        if (exists) return exists;
    }

    const student = {
        id: uuidv4(),
        mentorId,
        name,
        discord,
        major: major || '',
        createdAt: new Date().toISOString()
    };

    const { data, error } = await supabase.from('students').insert([student]).select().single();
    if (error) {
        console.error("Error adding student:", error);
        throw error;
    }
    return data;
}

async function updateStudent(id, updateData) {
    const { data, error } = await supabase.from('students').update(updateData).eq('id', id).select().single();
    if (error) {
        console.error("Error updating student:", error);
        throw error;
    }
    return data;
}

async function deleteStudent(id) {
    const { error } = await supabase.from('students').delete().eq('id', id);
    if (error) console.error("Error deleting student:", error);
    return !error;
}

async function bulkAddStudents(mentorId, studentsArray) {
    // Check globally — discord must be unique across all mentors
    const { data: existingStudents } = await supabase.from('students').select('discord');
    const existingDiscordNames = new Set(
        (existingStudents || []).map(s => s.discord).filter(Boolean)
    );

    const newStudents = [];
    const processedDiscordNames = new Set();

    for (const s of studentsArray) {
        const discord = s.discord ? s.discord.trim() : '';

        // Skip if discord exists in DB OR already processed in this batch
        if (discord && (existingDiscordNames.has(discord) || processedDiscordNames.has(discord))) {
            continue;
        }

        newStudents.push({
            id: uuidv4(),
            mentorId,
            name: s.name,
            discord: discord,
            major: s.major || '',
            createdAt: new Date().toISOString()
        });

        if (discord) {
            processedDiscordNames.add(discord);
        }
    }

    if (newStudents.length > 0) {
        const { error } = await supabase.from('students').insert(newStudents);
        if (error) console.error("Error bulk adding students:", error);
    }

    return newStudents;
}

// Ownership-enforcing variants for HTTP routes: a mentor may only mutate
// students in their own roster. Internal callers (auto-verify, registration
// sync) operate on trusted ids and keep using the base functions.
async function updateStudentOwned(id, mentorId, updateData) {
    const { data, error } = await supabase.from('students').update(updateData).eq('id', id).eq('mentorId', mentorId).select().maybeSingle();
    if (error) {
        console.error("Error updating student:", error);
        throw error;
    }
    return data; // null when not owned or missing
}

async function deleteStudentOwned(id, mentorId) {
    const { error, count } = await supabase.from('students').delete({ count: 'exact' }).eq('id', id).eq('mentorId', mentorId);
    if (error) {
        console.error("Error deleting student:", error);
        return false;
    }
    return true;
}

async function deleteAllStudents(ids, mentorId) {
    if (!ids || ids.length === 0) return true;
    let query = supabase.from('students').delete().in('id', ids);
    if (mentorId) query = query.eq('mentorId', mentorId);
    const { error } = await query;
    if (error) console.error("Error deleting all students:", error);
    return !error;
}

module.exports = { getStudents, addStudent, updateStudent, deleteStudent, bulkAddStudents, deleteAllStudents, updateStudentOwned, deleteStudentOwned };
