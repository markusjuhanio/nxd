// core/runtime/node.ts — Node major-version guard. Every entry point calls
// assertRequiredNodeMajor() first. The major version is pinned in the repo
// (package.json engines, .node-version, this file, docs) — pinned together
// per the project conventions → Repo checklist.

export const REQUIRED_NODE_MAJOR = 26;

export const isRequiredNodeMajor = (
  version = process.versions.node,
): boolean => {
  return Number(version.split('.')[0]) === REQUIRED_NODE_MAJOR;
};

export const assertRequiredNodeMajor = (
  version = process.versions.node,
): void => {
  if (!isRequiredNodeMajor(version)) {
    console.error(`node ${REQUIRED_NODE_MAJOR}.x required, found ${version}`);
    process.exit(1);
  }
};
