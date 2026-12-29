// Next.js Node runtime hook. Loads optional Sentry when SENTRY_DSN is set.
export async function register(){
 if(process.env.NEXT_RUNTIME==="edge")return;
 const {initMonitoring}=await import("./lib/monitoring");
 await initMonitoring();
}
