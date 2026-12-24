// Loaded into the server process beside the real server: reports its CPU, memory and event-loop delay.
import { monitorEventLoopDelay } from 'node:perf_hooks';
const h=monitorEventLoopDelay({resolution:10}); h.enable(); let last=process.cpuUsage(), t=performance.now();
setInterval(()=>{const u=process.cpuUsage(last), n=performance.now(); process.send?.({cpu:(u.user+u.system)/10/(n-t),rss:process.memoryUsage().rss/1e6,p99:h.percentile(99)/1e6,max:h.max/1e6}); last=process.cpuUsage(); t=n; h.reset();},1000).unref();
process.channel?.unref?.();
