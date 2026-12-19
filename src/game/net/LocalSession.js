// 本地同屏会话：在浏览器里以固定 60Hz 步长运行与服务器完全相同的 Simulation。
import { Simulation } from '../sim/Simulation.js';
import { DT, blankInput } from '../sim/constants.js';
import { wrapLevelIndex } from '../sim/levels.js';

export class LocalSession {
  constructor(levelIndex = 0) {
    this.levelIndex = levelIndex;
    this.sim = new Simulation(levelIndex);
    this.inputs = [blankInput(), blankInput()];
    this.acc = 0;
  }

  get state() {
    return this.sim.state;
  }

  setInputs(inputs) {
    this.inputs[0] = inputs[0] || blankInput();
    this.inputs[1] = inputs[1] || blankInput();
  }

  /** 推进真实时间 dt，返回这一帧内产生的所有模拟事件。 */
  update(dt) {
    this.acc += Math.min(Math.max(dt, 0), 0.1);
    const events = [];
    let guard = 0;
    while (this.acc >= DT && guard < 10) {
      this.sim.step(this.inputs);
      if (this.sim.events.length) events.push(...this.sim.events);
      this.acc -= DT;
      guard += 1;
      if (this.sim.state.status !== 'playing') {
        this.acc = 0;
        break;
      }
    }
    return events;
  }

  restart(levelIndex = this.levelIndex) {
    this.levelIndex = wrapLevelIndex(levelIndex);
    this.sim.reset(this.levelIndex);
    this.inputs = [blankInput(), blankInput()];
    this.acc = 0;
  }
}
