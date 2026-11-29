const {WorkerBase, sendIfConnected, serializeError} = require("./worker_base");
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

function forwardingReporter(clusterWorker) {
  const reporter = {};
  const eventNames = ['suiteStarted', 'suiteDone', 'specStarted', 'specDone'];

  for (const eventName of eventNames) {
    reporter[eventName] = function (payload) {
      const msg = {
        type: 'reporterEvent',
        eventName,
        payload: {
          ...payload,
          // IDs we get from -core are only unique within this process.
          // Make them globally unique by prepending the worker ID.
          id: `${clusterWorker.id}-${payload.id}`
        }
      };

      try {
        sendIfConnected(clusterWorker, msg);
      } catch (e) {
        if (e instanceof TypeError) {
          msg.payload = fixNonSerializableReporterEvent(payload);
          sendIfConnected(clusterWorker, msg);
        } else {
          throw e;
        }
      }
    };
  }

  return reporter;
}

function fixNonSerializableReporterEvent(payload) {
  payload = {...payload};

  for (const ak of ['passedExpectations', 'failedExpectations']) {
    if (payload[ak]) {
      payload[ak] = payload[ak].map(function(expectation) {
        expectation = {...expectation};

        for (const vk of ['expected', 'actual']) {
          try {
            JSON.stringify(expectation[vk]);
            // eslint-disable-next-line no-unused-vars
          } catch (ex) {
            expectation[vk] = '<not serializable>';
          }
        }

        return expectation;
      });
    }
  }

  return payload;
}


module.exports = ParallelWorker;
