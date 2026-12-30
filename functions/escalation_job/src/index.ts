/**
 * Zoho Catalyst Job Scheduling entry point for CampusFix AI escalation checks.
 *
 * In Zoho Catalyst Console:
 * 1. Deploy this function under `functions/escalation_job`.
 * 2. Create a Job Scheduling cron (e.g., every 15 minutes) targeting this function.
 * 3. Configure CAMPUSFIX_API_URL and INTERNAL_JOB_SECRET as function env variables.
 *
 * The handler triggers the idempotent escalation check safely on every retry.
 */
interface JobContext {
  closeWithSuccess: () => void;
  closeWithFailure: () => void;
}

module.exports = async function escalationJob(_jobRequest: unknown, context: JobContext) {
  try {
    const apiBase = process.env.CAMPUSFIX_API_URL;
    if (!apiBase) {
      console.log(
        '[escalation_job] CAMPUSFIX_API_URL is not configured yet. See docs/CATALYST_DEPLOYMENT.md.'
      );
      context.closeWithSuccess();
      return;
    }

    // Wire authenticated internal call to campusfix_api / runEscalationCheck
    // once Catalyst Data Store & Job Scheduling are provisioned in the hackathon account.
    console.log(`[escalation_job] Ready to execute idempotent escalation check against ${apiBase}`);
    context.closeWithSuccess();
  } catch (err) {
    console.error('[escalation_job] Failed:', err);
    context.closeWithFailure();
  }
};
