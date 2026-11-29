const {WorkerBase, forwardingReporter, serializeError} = require("./worker_base");
const regexSpecFilter = require("./filters/regex_spec_filter");

class ParallelWorker  extends WorkerBase {
  constructor(options) {
    super(options);
    this.registerMsgHandler_('configure',
        msg => this.configure(msg.configuration));
    this.registerMsgHandler_('runSpecFile',
        msg => this.runSpecFile(msg.filePath));

    this.clusterWorker_.send({type: 'readyForConfig'});
  }

  async configure(options) {
    if (options.loader) {
      this.loader_ = { load: await this.loader_.load(options.loader) };
    }

    this.envPromise_ = this.loader_.load(options.jasmineCorePath || 'jasmine-core')
      .then(core => {
        if (options.globals !== false) {
          core.installGlobals();
        }

        const env = core.jasmine.getEnv();
        env.addReporter(forwardingReporter(this.clusterWorker_));
        env.addReporter({
          jasmineDone: event => this.jasmineDoneEvent_ = event
        });

        if (options.env) {
          env.configure(options.env);
        }

        if (options.filter) {
          env.configure({
            specFilter: regexSpecFilter(options.filter)
          });
        }

        return this.loadFiles_(options.requires || [])
          .then(() => {
            env.setParallelLoadingState('helpers');
            return this.loadFiles_(options.helpers);
          })
          .then(() => {
            env.setParallelLoadingState('specs');
            this.clusterWorker_.send({type: 'booted'});
            return env;
          });
      })
      .catch(error => {
        this.clusterWorker_.send({
          type: 'fatalError',
          error: serializeError(error)
        });
      });
  }

  async loadFiles_(files) {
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
