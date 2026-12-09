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
