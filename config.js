const SPOTIFY_CONFIG = {
    CLIENT_ID: process.env.SPOTIFY_CLIENT_ID || '',
    CLIENT_SECRET: process.env.SPOTIFY_CLIENT_SECRET || '',
    REDIRECT_URI: process.env.SPOTIFY_REDIRECT_URI || '',
    SCOPES: [
        'user-read-private',
        'user-read-email',
        'user-read-playback-state',
        'user-modify-playback-state',
        'user-read-currently-playing',
        'playlist-read-private',
        'playlist-modify-private',
        'user-top-read'
    ].join(' ')
};

if (typeof module !== 'undefined' && module.exports) {
    module.exports = SPOTIFY_CONFIG;
}