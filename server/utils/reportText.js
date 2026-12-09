// server/utils/reportText.js
//
// Helpers for AI-generated report text.
// HARD RULE: if the AI fails, the app surfaces an error — it must NEVER
// fill in fake/placeholder text.

const PLACEHOLDER_PATTERNS = [
    /lorem ipsum/i,
    /\[your feedback here\]/i,
    /\[feedback\]/i,
    /placeholder/i,
    /AI not configured/i,
    /dummy text/i,
    /sample feedback/i,
    /failed to generate feedback/i,
    /feedback generation failed/i,
    /network error/i
];

/**
 * Throw if the given AI-generated report text is empty, missing, or looks
 * like placeholder/fallback content. Returns the trimmed text when valid.
 */
function assertValidReportText(text) {
    if (text === null || text === undefined) {
        throw new Error('AI feedback generation failed: empty response');
    }
    const trimmed = String(text).trim();
    if (!trimmed) {
        throw new Error('AI feedback generation failed: empty response');
    }
    for (const pattern of PLACEHOLDER_PATTERNS) {
        if (pattern.test(trimmed)) {
            throw new Error('AI feedback generation failed: placeholder content detected');
        }
    }
    return trimmed;
}

/**
 * Build a guaranteed-readable plain-text version of a student report DM.
 * This rides alongside the rich embed so recipients with embeds disabled
 * (or DMs landing in Message Requests) still see the full report.
 * Discord message content limit is 2000 chars — truncate defensively.
 */
function buildPlainTextReport({ mentorName, studentName, grade, result }) {
    const lines = [];
    lines.push('📝 **PLD Performance Report**' + (mentorName ? ` — from ${mentorName}` : ''));
    if (studentName) lines.push(`Student: ${studentName}`);
    if (grade) lines.push(`Grade: **${grade}/5**`);
    lines.push('');
    lines.push(result);
    let content = lines.join('\n');
    if (content.length > 1990) {
        content = content.slice(0, 1987) + '...';
    }
    return content;
}

/**
 * Plain-text version of the absence notification DM.
 */
function buildPlainTextAbsence({ mentorName, studentName, groupName, absenceCount }) {
    const lines = [];
    lines.push('⚠️ **Absence Notification**' + (mentorName ? ` — from ${mentorName}` : ''));
    lines.push(`Hello ${studentName},`);
    lines.push('');
    lines.push(`You have been marked as absent for the PLD session **"${groupName || 'today'}"**.`);
    if (!absenceCount || absenceCount <= 1) {
        lines.push('This is your first absence — it uses your 1 PTO.');
    } else {
        lines.push(`This is absence #${absenceCount} — your PTO was already used, so this absence counts against you.`);
    }
    return lines.join('\n');
}

module.exports = {
    assertValidReportText,
    buildPlainTextReport,
    buildPlainTextAbsence,
    PLACEHOLDER_PATTERNS
};
