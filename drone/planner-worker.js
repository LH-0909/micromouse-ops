import {planMission} from './planner.js';
self.onmessage=({data})=>{try{self.postMessage({id:data.id,result:planMission(data.options)});}catch(error){self.postMessage({id:data.id,error:error.message});}};
