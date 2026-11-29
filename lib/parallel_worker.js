const {WorkerBase, serializeError} = require("./worker_base");

class ParallelWorker  extends WorkerBase {
  constructor(options) {
    super(options);
    this.registerMsgHandler_('runSpecFile',
        msg => this.runSpecFile(msg.filePath));

    this.clusterWorker_.send({type: 'readyForConfig'});
  }

  async didBootEnv_(env, configuration) {
    // TODO: should there be a call to env.setParallelLoadingState('requires')
    // here, and a corresponding core update?
    await this.#loadFiles(configuration.requires || []);
    env.setParallelLoadingState('helpers');
    await this.#loadFiles(configuration.helpers || []);
    env.setParallelLoadingState('specs');
  }

  async #loadFiles(files) {
    for (const file of files) {
      await this.loader_.load(file);
    }
  }

  runSpecFile(specFilePath) {
    (async () => {
      this.jasmineDoneEvent_ = null;
      let env = await this.envPromise_;
      env.parallelReset();

      try {
        await this.loader_.load(specFilePath);
      } catch (error) {
        this.clusterWorker_.send({
          type: 'specFileLoadError',
          filePath: specFilePath,
          error: serializeError(error)
        });
        return;
      }

      await env.execute();

      if (!this.clusterWorker_.isConnected()) {
        return;
      }

      this.clusterWorker_.send({
        type: 'specFileDone',
        overallStatus: this.jasmineDoneEvent_.overallStatus,
        incompleteCode: this.jasmineDoneEvent_.incompleteCode,
        incompleteReason: this.jasmineDoneEvent_.incompleteReason,
        failedExpectations: this.jasmineDoneEvent_.failedExpectations,
        deprecationWarnings: this.jasmineDoneEvent_.deprecationWarnings,
      });
    })();
  }
}

module.exports = ParallelWorker;
