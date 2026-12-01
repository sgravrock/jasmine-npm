const path = require('node:path');
const {WorkerBase} = require("../worker_base");
const glob = require("glob");
const unWindows = require("../unWindows");
const {findDependents} = require('./module_dependendy_graph');

class WatchWorker extends WorkerBase {
  #configuration;

  constructor(options) {
    super(options);
    this.specFiles = [];
    this.helperFiles = [];
    this.requires = [];
    this.registerMsgHandler_('findDependencies',
      this.#findDependencies.bind(this));

    this.clusterWorker_.send({type: 'readyForConfig'});
  }

  async didBootEnv_(env, configuration) {
    this.#configuration = configuration;
  }

  async #findDependencies() {
    console.log('in findDependencies');
    console.log('config:', this.#configuration);

    if (this.#configuration.helpers) {
      this.addMatchingHelperFiles(this.#configuration.helpers);
    }

    if (this.#configuration.spec_files) {
      this.addMatchingSpecFiles(this.#configuration.spec_files);
    }

    // TODO requires too

    const deps = await findDependents([
      ...this.helperFiles,
      ...this.specFiles
    ]);

    this.clusterWorker_.send({type: 'fullDependencyGraph', data: deps});

    // TODO glob relative to this.projectBaseDir_
    // fullDependencyGraph
  }
}

// TODO: de-duplicate
WatchWorker.prototype.addMatchingSpecFiles = addFiles('specFiles');
WatchWorker.prototype.addMatchingHelperFiles = addFiles('helperFiles');

function addFiles(kind) {
  return function (files) {
    const fileArr = this[kind];

    const {includeFiles, excludeFiles} = files.reduce((ongoing, file) => {
      const hasNegation = file.startsWith('!');

      if (hasNegation) {
        file = file.substring(1);
      }

      return {
        includeFiles: ongoing.includeFiles.concat(!hasNegation ? [file] : []),
        excludeFiles: ongoing.excludeFiles.concat(hasNegation ? [file] : [])
      };
    }, { includeFiles: [], excludeFiles: [] });

    // TODO: need to set & use project base dir, or more likely move resolution out of the worker process
    const baseDir = path.join(process.cwd(), 'spec');
    console.log('baseDir:', baseDir);

    includeFiles.forEach(function(file) {
      const filePaths = glob
        .sync(file, { cwd: baseDir, ignore: excludeFiles })
        .map(function(f) {
          if (path.isAbsolute(f)) {
            return f;
          } else {
            return unWindows(path.join(baseDir, f));
          }
        })
        .filter(function(filePath) {
          return fileArr.indexOf(filePath) === -1;
        })
        // Sort file paths consistently. Glob <9 did this but Glob >= 9 doesn't.
        // Jasmine doesn't care about the order, but users might.
        .sort();

      filePaths.forEach(function(filePath) {
        fileArr.push(filePath);
      });
    });

    if (this.isVerbose_) {
      console.log(`File glob for ${kind}: ${files}`);
      console.log(`Resulting ${kind}: [${fileArr}]`);
    }
  };
}


module.exports = WatchWorker;
