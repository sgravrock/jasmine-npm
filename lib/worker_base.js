class WorkerBase {
  #msgHandlers;

  constructor(options) {
    this.loader_= options.loader;
    this.clusterWorker_ = options.clusterWorker;
    this.#msgHandlers = {};
    this.clusterWorker_.on('message', this.#handleMessage.bind(this));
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

module.exports = {WorkerBase};
