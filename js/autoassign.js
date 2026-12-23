// Tests that follow a tag: students who get the tag later receive the test too.
import { hasTag } from './tags.js';

export const followsTag = (exam, user) => (exam.autoTags || []).some((t) => hasTag(user.tags, t));

/**
 * What has to be written so every test reaches its tagged students: [{ exam, uids }].
 * Only adds. Ended tests are left alone, and so are students the admin unticked.
 */
export function autoAssignPlan(exams, users, now) {
  return exams.filter((e) => e.autoTags?.length && !(e.endAt != null && e.endAt <= now)).map((exam) => ({
    exam,
    uids: users.filter((u) => u.status === 'approved' && followsTag(exam, u) && !exam.autoExclude.includes(u.uid)
      && (!exam.allowedUids.includes(u.uid) || (exam.status === 'published' && !exam.visibleTo.includes(u.uid)))).map((u) => u.uid),
  })).filter((x) => x.uids.length);
}
