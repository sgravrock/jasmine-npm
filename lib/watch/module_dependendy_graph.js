const nodeModule = require('node:module');
const Loader = require('../loader');

// Returns an object that maps modules to their direct dependents
// Keys are URL strings, values are arrays of URL strings
// Modules will be loaded as part of the dependency-finding process.
// TODO: rename to findDependencies?
async function findDependents(rootPaths, options = {}) {
  const registerHooks = options.registerHooks || nodeModule.registerHooks;
  const loader = options.loader || new Loader();
  const urlDependents = {};

  const hooks = registerHooks({
    resolve: (specifier, context, nextResolve) => {
      // specifier isn't always the specifier that was used to import the
      // module. It may have been transformed by a previous resolve hook, or
      // converted to a file URL by Node itself. So it's not reliably useful for
      // anything except passing to nextResolve.
      const result = nextResolve(specifier, context);
      addResolution(context, result);
      return result;
    },
  });

  // Use try/finally rather than a using declaration so that the file will
  // at least parse in older Node versions. Even though watch mode isn't
  // supported in those versions, the file might still be imported.
  try {
    for (const r of rootPaths) {
      await loader.load(r);
    }

    return urlDependents;
  } finally {
    hooks.deregister();
  }

  function addResolution(context, result) {
    if (!context.parentURL) {
      // Indicates a module loaded directly by Node. Shouldn't happen, but
      // ignore it if it does.
      return;
    }

    if (!urlDependents[result.url]) {
      urlDependents[result.url] = [];
    }

    urlDependents[result.url].push(context.parentURL);
  }
}

function transitiveDependents(urlDependents, start) {
  const result = new Set();
  transitiveDependentsInto(urlDependents, start, result);
  return result;
}

function transitiveDependentsInto(urlDependents, start, result) {
  const directs = urlDependents[start];

  if (!directs) {
    return;
  }

  for (const d of directs) {
    result.add(d);
    transitiveDependentsInto(urlDependents, d, result);
  }
}

module.exports = {findDependents, transitiveDependents};
