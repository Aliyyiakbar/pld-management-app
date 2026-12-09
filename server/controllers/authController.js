// server/controllers/authController.js
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { createUser, findUserByUsername, findUserByDiscordId, updateUserPassword } = require('../models/userModel');
const { createRefreshToken, findRefreshToken, revokeRefreshToken, revokeFamily } = require('../models/refreshTokenModel');
const { randomUUID: uuidv4 } = require('crypto');
const verifications = require('../utils/verificationStore');
const { getJwtSecret } = require('../utils/jwtSecret');
const crypto = require('crypto');

const ACCESS_TOKEN_EXPIRY = '15m'; // 15 minutes
const REFRESH_TOKEN_EXPIRY_DAYS = 30;

const generateAccessToken = (user) => {
    return jwt.sign(
        { id: user.id, username: user.username, role: user.role, discordId: user.discordId },
        getJwtSecret(),
        { expiresIn: ACCESS_TOKEN_EXPIRY }
    );
};

const generateRefreshToken = async (userId, familyId = null) => {
    const token = uuidv4();
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + REFRESH_TOKEN_EXPIRY_DAYS);
    
    const refreshToken = await createRefreshToken({
        userId,
        token,
        expiresAt: expiresAt.toISOString(),
        familyId: familyId || uuidv4()
    });
    
    return refreshToken;
};

const getCookieOptions = (req) => {
    // Better detection: check the host header if available, fallback to env
    const host = req?.headers?.host || '';
    const isLocal = host.includes('localhost') || host.includes('127.0.0.1');
    
    const isProd = !isLocal || 
                   process.env.NODE_ENV === 'production' || 
                   process.env.RAILWAY_ENVIRONMENT_NAME === 'production' ||
                   process.env.RAILWAY_STATIC_URL;
    
    // In production (or cloud), we MUST use SameSite=None and Secure=true for cross-origin (Vercel -> Railway)
    const useSecure = isProd;
    const sameSite = useSecure ? 'none' : 'lax';
    
    const maxAgeMs = REFRESH_TOKEN_EXPIRY_DAYS * 24 * 60 * 60 * 1000;
    const expiresDate = new Date(Date.now() + maxAgeMs);

    console.log(`[AUTH DEBUG] Cookie Options - Host: ${host}, isProd: ${isProd}, Secure: ${useSecure}, SameSite: ${sameSite}`);

    return {
        httpOnly: true,
        secure: useSecure,
        sameSite: sameSite,
        path: '/', 
        maxAge: maxAgeMs,
        expires: expiresDate // Set both for maximum compatibility
    };
};

const setRefreshTokenCookie = (req, res, token) => {
    const options = getCookieOptions(req);
    console.log(`[AUTH] Setting refreshToken cookie. SECURE: ${options.secure}, SAMESITE: ${options.sameSite}`);
    res.cookie('refreshToken', token, options);
};

exports.register = async (req, res) => {
    try {
        const { username, password, discordId, firstName, lastName } = req.body;
        if (!username || !password || !discordId || !firstName || !lastName) return res.status(400).json({ error: 'Missing required configuration fields' });

        if (/\s/.test(username)) {
            return res.status(400).json({ error: 'Username cannot contain spaces' });
        }

        if (typeof password !== 'string' || password.length < 8) {
            return res.status(400).json({ error: 'Password must be at least 8 characters long' });
        }

        if (typeof username !== 'string' || username.length < 3 || username.length > 32) {
            return res.status(400).json({ error: 'Username must be 3-32 characters long' });
        }

        const existing = await findUserByUsername(username);
        if (existing) return res.status(400).json({ error: 'Username taken' });

        const existingDiscord = await findUserByDiscordId(discordId);
        if (existingDiscord) return res.status(400).json({ error: 'This Discord account is already registered.' });

        // Enforce Discord ownership proof: the user must have completed the
        // DM code verification (/register + /verify) within the last 15 minutes.
        // Without this check anyone could register an account bound to another
        // person's Discord username — including a mentor's — and inherit their role.
        const isDemo = process.env.PLD_DEMO_MODE === '1';
        const proof = verifications[discordId];
        if (!isDemo && (!proof || proof.verified !== true || proof.type === 'password_reset' || (proof.expiresAt && proof.expiresAt < Date.now()))) {
            return res.status(403).json({ error: 'Discord account not verified. Please verify your Discord account first.' });
        }

        let role = 'student';
        const client = req.discordClient;

        if (!isDemo && (!client || !client.isReady())) {
            return res.status(503).json({ error: 'Discord verification service is currently unavailable. Please try again later.' });
        }

        const guildId = process.env.DISCORD_GUILD_ID;
        const studentRoleId = process.env.DISCORD_STUDENT_ROLE_ID;
        const mentorRoleId = process.env.DISCORD_MENTOR_ROLE_ID;

        if (isDemo) {
            // demo mode: no Discord bot exists — everyone registers as a student
            console.log(`[DEMO] Registering ${username} as student (Discord verification skipped)`);
        }
        try {
            if (isDemo) {
                // skip guild resolution entirely
            } else {
            const guild = client.guilds.cache.get(guildId);
            if (!guild) {
                return res.status(500).json({ error: 'System is not configured with a valid Discord server.' });
            }

            const members = await guild.members.fetch({ query: discordId, limit: 10 });
            const member = members.find(m => m.user.username.toLowerCase() === discordId.toLowerCase());

            if (!member) {
                return res.status(404).json({ error: 'You are not in the Discord server. Please join the server first before registering.' });
            }

            if (member.roles.cache.has(mentorRoleId)) {
                role = 'mentor';
            } else if (member.roles.cache.has(studentRoleId)) {
                role = 'student';
            }
            }
        } catch (discordErr) {
            console.error("Failed to fetch discord role on register:", discordErr);
            return res.status(500).json({ error: 'Failed to communicate with Discord for verification.' });
        }

        const hashedPassword = await bcrypt.hash(password, 10);
        delete verifications[discordId];
        const user = await createUser(username, hashedPassword, discordId, role, 'Undeclared', firstName, lastName);

        if (discordId && role === 'student') {
            try {
                const { supabase } = require('../models/db');
                const { data: existingStudent } = await supabase
                    .from('students')
                    .select('id')
                    .ilike('discord', discordId)
                    .maybeSingle();

                if (existingStudent) {
                    await supabase
                        .from('students')
                        .update({ discord_verified: true, name: `${firstName} ${lastName}` })
                        .eq('id', existingStudent.id);
                } else {
                    await supabase.from('students').insert([{
                        id: uuidv4(),
                        mentorId: null,
                        name: `${firstName} ${lastName}`,
                        discord: discordId,
                        major: 'Undeclared',
                        discord_verified: true,
                        createdAt: new Date().toISOString()
                    }]);
                }
            } catch (e) {
                console.warn('[Register] Could not auto-verify or insert student record:', e.message);
            }
        }

        const accessToken = generateAccessToken(user);
        const refreshToken = await generateRefreshToken(user.id);
        
        setRefreshTokenCookie(req, res, refreshToken.token);

        res.json({
            accessToken,
            user: {
                id: user.id,
                username: user.username,
                role: user.role,
                discordId: user.discordId,
                avatar: user.avatar,
                firstName: user.firstName,
                lastName: user.lastName,
                major: user.major
            }
        });
    } catch (err) {
        console.error('[ERROR]', err);
        res.status(500).json({ error: 'Internal server error' });
    }
};

// Server-verified admin login. The admin password is a server-only secret
// (ADMIN_PASSWORD) — it must never ship in the client bundle.
exports.adminLogin = async (req, res) => {
    try {
        const { username, password } = req.body || {};
        let validAdminPass = process.env.ADMIN_PASSWORD;
        if (!validAdminPass && process.env.PLD_DEMO_MODE === '1') {
            // Demo instances are throwaway — a documented default is fine here
            // and lets evaluators explore the admin panel.
            validAdminPass = 'admin12345';
        }
        if (!validAdminPass) {
            return res.status(503).json({ error: 'Admin login is not configured on this server' });
        }

        const crypto = require('crypto');
        const a = Buffer.from(String(password || ''));
        const b = Buffer.from(String(validAdminPass));
        const match = username === 'admin' && a.length === b.length && crypto.timingSafeEqual(a, b);
        if (!match) {
            return res.status(401).json({ error: 'Invalid admin credentials' });
        }

        const accessToken = jwt.sign(
            { id: 'admin-user', username: 'admin', role: 'admin' },
            getJwtSecret(),
            { expiresIn: '8h' }
        );
        res.json({ accessToken, user: { id: 'admin-user', username: 'admin', role: 'admin' } });
    } catch (err) {
        console.error('[ERROR]', err);
        res.status(500).json({ error: 'Internal server error' });
    }
};

exports.login = async (req, res) => {
    try {
        const { username, password } = req.body;
        console.log(`[LOGIN ATTEMPT] Username: ${username}`);

        const user = await findUserByUsername(username);
        if (!user) {
            console.log(`[LOGIN FAILED] User not found: ${username}`);
            return res.status(401).json({ error: 'Invalid credentials' });
        }

        console.log(`[LOGIN] User found, comparing password...`);
        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) {
            console.log(`[LOGIN FAILED] Password mismatch for: ${username}`);
            return res.status(401).json({ error: 'Invalid credentials' });
        }

        console.log(`[LOGIN] Password matched. Generating tokens...`);
        const accessToken = generateAccessToken(user);
        
        console.log(`[LOGIN] Generating refresh token for user ID: ${user.id}`);
        const refreshToken = await generateRefreshToken(user.id);
        
        console.log(`[LOGIN] Setting refresh token cookie...`);
        setRefreshTokenCookie(req, res, refreshToken.token);

        console.log(`[LOGIN SUCCESS] User: ${username}`);
        res.json({
            accessToken,
            user: {
                id: user.id,
                username: user.username,
                role: user.role,
                discordId: user.discordId,
                avatar: user.avatar,
                firstName: user.firstName,
                lastName: user.lastName,
                major: user.major
            }
        });
    } catch (err) {
        console.error('[LOGIN ERROR] Full stack trace:', err);
        res.status(500).json({ error: err.message || 'Internal server error during login' });
    }
};

exports.refreshToken = async (req, res) => {
    try {
        console.log(`[AUTH] Refresh Request. Origin: ${req.headers.origin}`);
        console.log('[AUTH] Cookies received:', JSON.stringify(req.cookies));
        
        const { refreshToken: token } = req.cookies;
        
        if (!token) {
            console.warn('[AUTH] Refresh token MISSING from cookies.');
            console.log('[AUTH] All Cookies received:', JSON.stringify(req.cookies));
            return res.status(401).json({ error: 'Refresh token missing from cookies' });
        }

        const refreshToken = await findRefreshToken(token);
        
        if (!refreshToken) {
            console.warn('[AUTH] Refresh token NOT FOUND in database:', token.substring(0, 8) + '...');
            return res.status(401).json({ error: 'Invalid refresh token (not found in DB)' });
        }

        const isRevoked = refreshToken.isRevoked === undefined ? refreshToken.is_revoked : refreshToken.isRevoked;
        const expiresAt = refreshToken.expiresAt === undefined ? refreshToken.expires_at : refreshToken.expiresAt;
        const familyId = refreshToken.familyId === undefined ? refreshToken.family_id : refreshToken.familyId;
        const userId = refreshToken.userId === undefined ? refreshToken.user_id : refreshToken.userId;

        if (isRevoked) {
            // Potential reuse detected! Revoke whole family.
            await revokeFamily(familyId);
            const { maxAge, ...clearOptions } = getCookieOptions();
            res.clearCookie('refreshToken', clearOptions);
            return res.status(403).json({ error: 'Token reuse detected. All sessions revoked.' });
        }

        if (new Date(expiresAt) < new Date()) {
            return res.status(401).json({ error: 'Refresh token expired' });
        }

        // Revoke old token (rotation)
        await revokeRefreshToken(refreshToken.id);

        const { supabase } = require('../models/db');
        const { data: user, error: userError } = await supabase
            .from('users')
            .select('*')
            .eq('id', userId)
            .single();

        if (userError || !user) {
            return res.status(401).json({ error: 'User not found' });
        }

        const newAccessToken = generateAccessToken(user);
        const newRefreshToken = await generateRefreshToken(user.id, familyId);
        
        setRefreshTokenCookie(req, res, newRefreshToken.token);

        res.json({ accessToken: newAccessToken });
    } catch (err) {
        console.error('Refresh Token Error:', err);
        res.status(500).json({ error: 'Internal server error' });
    }
};

exports.logout = async (req, res) => {
    const { refreshToken: token } = req.cookies;
    if (token) {
        try {
            const refreshToken = await findRefreshToken(token);
            if (refreshToken) {
                await revokeRefreshToken(refreshToken.id);
            }
        } catch (err) {
            console.error('Logout revocation error:', err);
        }
    }
    const { maxAge, ...clearOptions } = getCookieOptions(req);
    res.clearCookie('refreshToken', clearOptions);
    res.json({ success: true, message: 'Logged out successfully' });
};

exports.requestPasswordReset = async (req, res) => {
    try {
        const { discordUsername } = req.body;
        if (!discordUsername) return res.status(400).json({ error: 'Discord username required' });

        const user = await findUserByDiscordId(discordUsername);
        if (!user) return res.status(404).json({ error: 'Account not found with this Discord username' });

        // Demo mode: no Discord bot — return the reset code in the response
        if (process.env.PLD_DEMO_MODE === '1') {
            const demoCode = crypto.randomInt(100000, 1000000).toString();
            verifications[discordUsername] = {
                code: demoCode,
                type: 'password_reset',
                username: user.username,
                timestamp: Date.now(),
                expiresAt: Date.now() + 10 * 60 * 1000,
                attempts: 0
            };
            return res.json({ success: true, message: `[DEMO] Reset "sent" — use the code shown`, demoCode });
        }

        const client = req.discordClient;
        if (!client) return res.status(500).json({ error: 'Discord Client not initialized' });

        const guildId = process.env.DISCORD_GUILD_ID;
        const guild = client.guilds.cache.get(guildId);
        if (!guild) return res.status(500).json({ error: 'Bot is not in the configured server' });

        // Find user in discord
        let member;
        try {
            const members = await guild.members.fetch({ query: discordUsername, limit: 10 });
            member = members.find(m => m.user.username.toLowerCase() === discordUsername.toLowerCase());
        } catch (err) {
            console.error('Member fetch error:', err);
        }

        if (!member) {
            return res.status(404).json({ error: `Discord user '${discordUsername}' not found in the server.` });
        }

        // Sweep expired reset codes so the store cannot grow unboundedly
        const now = Date.now();
        for (const key of Object.keys(verifications)) {
            const entry = verifications[key];
            if (entry?.type === 'password_reset' && entry.expiresAt && entry.expiresAt < now) {
                delete verifications[key];
            }
        }

        const code = crypto.randomInt(100000, 1000000).toString();
        verifications[discordUsername] = {
            code,
            type: 'password_reset',
            username: user.username,
            timestamp: now,
            expiresAt: now + 10 * 60 * 1000, // 10 minutes
            attempts: 0
        };

        try {
            await member.send(`Your PLD Password Reset Code is: **${code}**`);
            res.json({ success: true, message: `Reset code sent to ${discordUsername} via Discord DM.` });
        } catch (dmError) {
            console.error("DM Error", dmError);
            return res.status(500).json({ error: 'Failed to send DM. Please allow DMs from this server.' });
        }
    } catch (err) {
        console.error('[ERROR]', err);
        res.status(500).json({ error: 'Internal server error' });
    }
};

exports.resetPassword = async (req, res) => {
    try {
        const { discordUsername, code, newPassword } = req.body;
        if (!discordUsername || !code || !newPassword) return res.status(400).json({ error: 'Missing fields' });

        const record = verifications[discordUsername];
        if (!record || record.type !== 'password_reset') {
            return res.status(400).json({ error: 'No reset request found or code expired. Please request a new code.' });
        }

        if (record.expiresAt && record.expiresAt < Date.now()) {
            delete verifications[discordUsername];
            return res.status(400).json({ error: 'Reset code expired. Please request a new code.' });
        }

        record.attempts = (record.attempts || 0) + 1;
        if (record.attempts > 5) {
            delete verifications[discordUsername];
            return res.status(429).json({ error: 'Too many invalid attempts. Please request a new code.' });
        }

        if (record.code !== code) {
            return res.status(400).json({ error: 'Invalid verification code.' });
        }

        if (typeof newPassword !== 'string' || newPassword.length < 8) {
            return res.status(400).json({ error: 'Password must be at least 8 characters long' });
        }

        const hashedPassword = await bcrypt.hash(newPassword, 10);

        // Resolve the user id first — updateUserPassword keys on the id, not the username
        let resetUserId = null;
        try {
            const { supabase } = require('../models/db');
            const { data: resetUser } = await supabase
                .from('users')
                .select('id')
                .eq('username', record.username)
                .single();
            resetUserId = resetUser && resetUser.id;
        } catch (lookupErr) {
            console.error('[AUTH] Failed to look up user for password reset:', lookupErr.message);
        }
        if (!resetUserId) {
            return res.status(500).json({ error: 'Account lookup failed during reset. Please try again.' });
        }

        const updated = await updateUserPassword(resetUserId, hashedPassword);
        if (!updated) {
            return res.status(500).json({ error: 'Password update failed. Please try again.' });
        }

        // Invalidate all existing sessions after a reset
        try {
            const { revokeAllUserTokens } = require('../models/refreshTokenModel');
            await revokeAllUserTokens(resetUserId);
        } catch (revokeErr) {
            console.error('[AUTH] Failed to revoke sessions after password reset:', revokeErr.message);
        }

        // Clean up
        delete verifications[discordUsername];

        res.json({ success: true, message: 'Password updated successfully. You can now login.' });
    } catch (err) {
        console.error('[ERROR]', err);
        res.status(500).json({ error: 'Internal server error' });
    }
};

exports.discordCallback = async (req, res) => {
    try {
        const { code } = req.body;
        if (!code) {
            return res.status(400).json({ error: 'OAuth code missing' });
        }

        const clientId = process.env.DISCORD_CLIENT_ID;
        const clientSecret = process.env.DISCORD_CLIENT_SECRET;
        const redirectUri = process.env.REDIRECT_URI;

        if (!clientId || !clientSecret || !redirectUri) {
            console.error("Missing Discord OAuth credentials in environment variables.");
            return res.status(500).json({ error: 'Server is missing Discord OAuth configuration.' });
        }

        // 1. Exchange the code for an access token using standard fetch
        const tokenParams = new URLSearchParams({
            client_id: clientId,
            client_secret: clientSecret,
            grant_type: 'authorization_code',
            code,
            redirect_uri: redirectUri
        });

        const tokenResponse = await fetch('https://discord.com/api/oauth2/token', {
            method: 'POST',
            body: tokenParams,
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
        });

        if (!tokenResponse.ok) {
            const errorData = await tokenResponse.json();
            console.error('Failed to exchange code:', errorData);
            return res.status(400).json({ error: 'Failed to exchange Discord authorization code' });
        }

        const tokenData = await tokenResponse.json();
        const discordAccessToken = tokenData.access_token;

        // 2. Fetch the user's Discord profile
        const userResponse = await fetch('https://discord.com/api/users/@me', {
            headers: { Authorization: `Bearer ${discordAccessToken}` }
        });

        if (!userResponse.ok) {
            return res.status(400).json({ error: 'Failed to fetch Discord user profile' });
        }

        const discordUser = await userResponse.json();
        const discordUsername = discordUser.username; // Note: In newer Discord, tag might be just username

        // 3. Check if user already exists
        let user = await findUserByDiscordId(discordUsername);

        // Auto-assign role just like standard register
        let role = 'student'; // Default fallback
        const client = req.discordClient;
        if (client) {
            const guildId = process.env.DISCORD_GUILD_ID;
            const studentRoleId = process.env.DISCORD_STUDENT_ROLE_ID;
            const mentorRoleId = process.env.DISCORD_MENTOR_ROLE_ID;

            try {
                const guild = client.guilds.cache.get(guildId);
                if (guild) {
                    const members = await guild.members.fetch({ query: discordUsername, limit: 10 });
                    const member = members.find(m => m.user.username.toLowerCase() === discordUsername.toLowerCase());

                    if (member) {
                        if (member.roles.cache.has(mentorRoleId)) role = 'mentor';
                        else if (member.roles.cache.has(studentRoleId)) role = 'student';
                    }
                }
            } catch (discordErr) {
                console.error("Failed to fetch discord role on OAuth login:", discordErr);
            }
        }

        if (!user) {
            // Register them automatically with a random password because they are using OAuth
            const randomPassword = uuidv4();
            const hashedPassword = await bcrypt.hash(randomPassword, 10);

            // Major can be updated later by the user
            user = await createUser(discordUsername, hashedPassword, discordUsername, role, "Undeclared");
        } else {
            // Optional: Update their role dynamically every time they log in if they got promoted/demoted
            // We'd need an `updateUserRole` in model.
        }

        // Auto-verify in students table: they logged in via Discord → they're in the server
        if (role === 'student' && discordUsername) {
            try {
                const { supabase } = require('../models/db');

                const { data: existingStudent } = await supabase
                    .from('students')
                    .select('id')
                    .ilike('discord', discordUsername)
                    .maybeSingle();

                if (existingStudent) {
                    await supabase
                        .from('students')
                        .update({ discord_verified: true })
                        .eq('id', existingStudent.id);
                } else {
                    // Insert them into the roster so they appear in "Manage Students"
                    const { randomUUID: uuidv4 } = require('crypto');
                    await supabase.from('students').insert([{
                        id: uuidv4(),
                        mentorId: null,
                        name: discordUsername,
                        discord: discordUsername,
                        major: 'Undeclared',
                        discord_verified: true,
                        createdAt: new Date().toISOString()
                    }]);
                }
            } catch (e) {
                console.warn('[OAuth] Could not auto-verify or insert student record:', e.message);
            }
        }

        // 4. Generate Tokens
        const accessToken = generateAccessToken(user);
        const refreshToken = await generateRefreshToken(user.id);

        setRefreshTokenCookie(req, res, refreshToken.token);

        res.json({
            accessToken,
            user: {
                id: user.id,
                username: user.username,
                role: user.role,
                discordId: user.discordId,
                avatar: user.avatar,
                firstName: user.firstName,
                lastName: user.lastName,
                major: user.major
            }
        });

    } catch (err) {
        console.error('Discord OAuth Error:', err);
        res.status(500).json({ error: 'Discord Authentication Failed' });
    }
};
