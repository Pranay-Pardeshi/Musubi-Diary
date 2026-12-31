// Vercel Serverless Function: serves public Firebase Web App config from Vercel Environment Variables
export function GET() {
    const config = {
        apiKey: process.env.FIREBASE_API_KEY || "",
        authDomain: process.env.FIREBASE_AUTH_DOMAIN || "",
        projectId: process.env.FIREBASE_PROJECT_ID || "",
        storageBucket: process.env.FIREBASE_STORAGE_BUCKET || "",
        messagingSenderId: process.env.FIREBASE_MESSAGING_SENDER_ID || "",
        appId: process.env.FIREBASE_APP_ID || "",
        measurementId: process.env.FIREBASE_MEASUREMENT_ID || ""
    };

    const body = `window.__MUSUBI_FIREBASE_CONFIG__ = ${JSON.stringify(config)};`;
    return new Response(body, {
        status: 200,
        headers: {
            "Content-Type": "application/javascript; charset=utf-8",
            "Cache-Control": "no-store, max-age=0"
        }
    });
}
