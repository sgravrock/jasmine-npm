const {WorkerBase} = require("../worker_base");
const {findDependencies} = require('./module_dependendy_graph');

class WatchWorker extends WorkerBase {
  #findDependencies;

  constructor(options = {}) {
    super(options);
    this.#findDependencies = options.findDependencies || findDependencies;
    this.registerMsgHandler_('findDependencies',
      this.#handleFindDependenciesMsg.bind(this));

    this.clusterWorker_.send({type: 'readyForConfig'});
  }

  async #handleFindDependenciesMsg(msg) {
    const dependecyGraph = await this.#findDependencies(msg.roots);
    this.clusterWorker_.send({
      type: 'fullDependencyGraph',
      data: dependecyGraph
    });
  }
}

module.exports = WatchWorker;
