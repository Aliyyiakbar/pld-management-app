const WEAK_JWT_SECRETS = new Set(['secret', 'changeme', 'default', 'jwt_secret']);

// Memoized so every caller in the process shares one ephemeral demo secret —
// generating per-call would make tokens unverifiable across modules.
let generatedDemoSecret = null;

function assertJwtSecretOrThrow() {
    const rawSecret = process.env.JWT_SECRET;
    const secret = typeof rawSecret === 'string' ? rawSecret.trim() : '';

    if (!secret || WEAK_JWT_SECRETS.has(secret.toLowerCase())) {
        if (process.env.PLD_DEMO_MODE === '1') {
            // Demo mode is explicitly ephemeral — a random per-boot secret is
            // correct there (tokens dying on restart is a feature, not a bug).
            if (!generatedDemoSecret) {
                generatedDemoSecret = require('crypto').randomBytes(48).toString('hex');
                console.log('[DEMO MODE] Generated ephemeral JWT_SECRET for this boot.');
            }
            return generatedDemoSecret;
        }
        throw new Error('Invalid JWT_SECRET: configure a non-default JWT secret before startup.');
    }

    return secret;
}

module.exports = {
    assertJwtSecretOrThrow
};
