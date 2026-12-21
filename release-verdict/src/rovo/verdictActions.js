import { previewCourtroomVerdictUpdate, updateCourtroomVerdict } from '../courtroom/service';

const inputOf = (event) => event?.payload || event || {};

export async function previewCourtroomVerdictUpdateAction(event = {}) {
  const { pageId, projectKey, releaseName, spaceKey, verdict, targetDate = '', rationale } = inputOf(event);
  try {
    const preview = await previewCourtroomVerdictUpdate({
      pageId, projectKey, releaseName, spaceKey, verdict, targetDate, rationale,
    });
    return {
      ...preview,
      reviewedPreview: JSON.stringify(preview),
      nextStep: 'Review the exact before and after values. Nothing was changed.',
    };
  } catch {
    return { error: 'Could not preview that existing verdict page. Check its ID, release, space and proposed values. Nothing changed.' };
  }
}

export async function updateCourtroomVerdictAction(event = {}) {
  const { confirmed, reviewedPreview } = inputOf(event);
  if (confirmed !== true) return { error: 'Explicitly confirm the exact Confluence preview before updating it. Nothing changed.' };
  let preview;
  try {
    if (typeof reviewedPreview !== 'string' || reviewedPreview.length > 24000) throw new Error();
    preview = JSON.parse(reviewedPreview);
    if (!preview || typeof preview !== 'object' || !preview.before || !preview.after) throw new Error();
  } catch {
    return { error: 'Generate and review a fresh verdict preview first. Nothing changed.' };
  }
  try {
    const result = await updateCourtroomVerdict({ confirmed: true, preview });
    return {
      ...result,
      status: result.verified === true ? 'verified' : 'unverified',
      nextStep: result.verified === true
        ? 'The updated verdict was read back from Confluence.'
        : 'Read the Confluence page before retrying. The update was not verified.',
    };
  } catch {
    return { error: 'The verdict could not be verified. Reopen the page and generate a fresh preview before trying again.' };
  }
}
