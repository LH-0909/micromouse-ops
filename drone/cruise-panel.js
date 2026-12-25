import {cruiseError} from './site.js';

// Keep typed values separate from the active plan until the worker has
// validated the complete remaining path. A rejected height never starts a flight.
export function cruisePanel(apply) {
  const $=id=>document.getElementById(id);
  const form=$('cruise'),input=$('cruise-input'),slider=$('cruise-slider');
  const button=$('cruise-apply'),error=$('cruise-error');
  let active=null, draft=null, locked=true;
  function display(message=''){
    if(document.activeElement!==input)input.value=Number.isFinite(draft)?draft:'';
    if(Number.isFinite(draft))slider.value=draft;
    const invalid=cruiseError(draft);
    input.setAttribute('aria-invalid',String(!!invalid));
    error.textContent=message||invalid;
    error.hidden=!error.textContent;
    input.disabled=slider.disabled=locked;
    button.disabled=locked||!!invalid||active===draft;
  }
  input.oninput=()=>{draft=input.valueAsNumber;display();};
  slider.oninput=()=>{draft=slider.valueAsNumber;display();};
  form.onsubmit=e=>{
    e.preventDefault();
    if(!button.disabled)apply(draft);
  };
  form.onkeydown=e=>{
    if(e.key==='Escape'){input.blur();draft=active;display();}
  };
  return {
    sync(config){
      active=draft=config.cruiseAltitude;
      input.value=active??'';
      display();
    },
    lock(value){if(value!==locked){locked=value;display();}},
    reject(message){display(message);}
  };
}
