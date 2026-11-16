// core/runtime/node.ts — Node major guard. Every entry point calls assertNodeMajor()
// first. The major is pinned in the repo (package.json engines, .node-version,
// this file, docs) — pinned together per the project conventions → Repo checklist.

export const NODE_MAJOR = 26;

export const nodeMajorOk = (version = process.versions.node): boolean => {
  return Number(version.split('.')[0]) === NODE_MAJOR;
};

export const assertNodeMajor = (version = process.versions.node): void => {
  if (!nodeMajorOk(version)) {
    console.error(`node ${NODE_MAJOR}.x required, found ${version}`);
    process.exit(1);
  }
};
