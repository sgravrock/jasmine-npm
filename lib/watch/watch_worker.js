const {WorkerBase} = require("../worker_base");
const {findDependents} = require('./module_dependendy_graph');

class WatchWorker extends WorkerBase {
  #findDependents;

  constructor(options = {}) {
    super(options);
    this.#findDependents = options.findDependents || findDependents;
    this.registerMsgHandler_('findDependencies',
      this.#findDependencies.bind(this));

    this.clusterWorker_.send({type: 'readyForConfig'});
  }

  async #findDependencies(msg) {
    const dependecyGraph = await this.#findDependents(msg.roots);
    this.clusterWorker_.send({
      type: 'fullDependencyGraph',
      data: dependecyGraph
    });
  }
}

module.exports = WatchWorker;
