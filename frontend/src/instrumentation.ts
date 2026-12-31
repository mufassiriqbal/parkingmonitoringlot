export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { writeNewEpoch } = await import("./lib/epoch");
    writeNewEpoch();
  }
}
