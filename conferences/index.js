// The conference profiles, by id; the first is the default.
// (imported at this module's ?v=<version> URL, see checker.js)
const V = new URL(import.meta.url).search;
const { default: usenix27 } = await import(`./usenix27.js${V}`);
const { default: dimva27 } = await import(`./dimva27.js${V}`);

const CONFERENCES = Object.freeze({ usenix27, dimva27 });
export default CONFERENCES;

// The rules to check a paper against: the conference's submission rules, or
// with cameraReady its rules for final papers (the profile's `camera` fields
// override the submission ones).
export function profileFor(id, cameraReady = false) {
  const profile = CONFERENCES[id];
  return cameraReady
    ? Object.freeze({ ...profile, ...profile.camera, cameraReady: true })
    : profile;
}
