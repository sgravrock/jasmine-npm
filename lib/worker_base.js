class WorkerBase {
  #msgHandlers;

  constructor(options) {
    this.loader_= options.loader;
    this.clusterWorker_ = options.clusterWorker;
    this.#msgHandlers = {};
    this.clusterWorker_.on('message', this.#handleMessage.bind(this));

    // Install global error handlers now, before jasmine-core is booted.
    // That allows jasmine-core to override them with its own more specific
    // handling. These handlers will take care of errors that occur in between
    // spec files.
    for (const errorType of ['uncaughtException', 'unhandledRejection']) {
      options.process.on(errorType, error => {
        const sent = sendIfConnected(this.clusterWorker_, {
          type: errorType,
          error: serializeError(error)
        });

        if (!sent) {
          console.error(`${errorType} in Jasmine worker process after disconnect:`,
            error);
          console.error('This error cannot be reported properly because it ' +
            'happened after the worker process was disconnected.'
          );
        }
      });
    }
  }

  registerMsgHandler_(name, handler) {
    this.#msgHandlers[name] = handler;
  }

  #handleMessage(msg) {
    if (this.#msgHandlers[msg.type]) {
      this.#msgHandlers[msg.type](msg);
    } else {
      console.error('Jasmine worker got an unrecognized message:', msg);
    }
  }
}

function sendIfConnected(clusterWorker, msg) {
  if (clusterWorker.isConnected()) {
    try {
      clusterWorker.send(msg);
      return true;
    } catch (e) {
      // EPIPE may be thrown if the worker receives a disconnect between
      // the calls to isConnected() and send() above.
      if (e.code !== 'EPIPE') {
        throw e;
      }
    }
  }

  return false;
}

function serializeError(error) {
  return {
    message: error.message,
    stack: error.stack
  };
}

module.exports = {WorkerBase, sendIfConnected, serializeError};
