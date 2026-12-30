// Project NINE: isolated acceptance sample, no network, drafts, timers or message delivery.
// Based on docs/chat-presence.md. Clock is injected. suitable is decided elsewhere from already-sent messages.
// TTL defaults are illustrative; no application setting is changed.
function createPresenceGate({thresholdMs=15000,ttlMs=10000}={}){
  let active=null, enabled=true, waitingSince=null, revision=0, seq=0;
  function expire(now){if(active&&now>=active.expiresAt)active=null;}
  return {
    setEnabled(value){enabled=!!value;if(!enabled)active=null;},
    wait(now){waitingSince=now;},
    signal({sessionId,now,typing}){
      expire(now);
      if(!enabled||!typing){active=null;return;}
      if(typeof sessionId!=="string"||!sessionId)return;
      if(!active||active.id!==sessionId)active={id:sessionId,epoch:++seq,expiresAt:now+ttlMs,checked:false,candidate:false};
      else active.expiresAt=now+ttlMs;
    },
    messageArrived(){revision++;active=null;waitingSince=null;},
    leave(){active=null;waitingSince=null;},
    tick(now,{suitable=false}={}){
      expire(now);
      if(!enabled||!active||active.checked||waitingSince===null||now-waitingSince<thresholdMs)return null;
      active.checked=true;
      if(!suitable)return null;
      active.candidate=true;
      return Object.freeze({epoch:active.epoch,revision});
    },
    commit(token,now){
      expire(now);
      if(!enabled||!active||!active.candidate||!token||token.epoch!==active.epoch||token.revision!==revision)return false;
      active.candidate=false;
      return true;
    },
    visible(now){expire(now);return enabled&&active!==null;}
  };
}

function runAcceptance(create){
  let count=0;
  function check(ok,msg){if(!ok)throw new Error(msg);count++;}
  function prepare(){const g=create();g.wait(0);g.signal({sessionId:"sample",now:1000,typing:true});g.signal({sessionId:"sample",now:9000,typing:true});return g;}
  let g=prepare();
  check(g.visible(10000),"active presence");
  check(g.tick(14999,{suitable:true})===null,"not before threshold");
  let token=g.tick(15000,{suitable:true});
  check(!!token,"one decision");
  check(g.tick(15001,{suitable:true})===null,"no repeat");
  check(g.commit(token,15002),"valid candidate");
  check(!g.commit(token,15003),"no duplicate commit");
  g=prepare();
  check(g.tick(15000,{suitable:false})===null,"silence allowed");
  check(g.tick(15001,{suitable:true})===null,"no reconsidering same session");
  g=prepare();token=g.tick(15000,{suitable:true});g.messageArrived();
  check(!g.commit(token,15001),"new user message invalidates queued send");
  check(!g.visible(15001),"message ends presence");
  g=prepare();token=g.tick(15000,{suitable:true});g.setEnabled(false);
  check(!g.visible(15001)&&!g.commit(token,15001),"off cancels candidate");
  g.setEnabled(true);check(!g.visible(15001),"enable doesn't revive old presence");
  g=prepare();token=g.tick(15000,{suitable:true});
  check(!g.commit(token,19000),"expired state cannot send");
  g=prepare();token=g.tick(15000,{suitable:true});g.leave();
  check(!g.commit(token,15001),"leaving cancels");
  g=prepare();token=g.tick(15000,{suitable:true});g.signal({sessionId:"sample",now:15001,typing:false});
  check(!g.commit(token,15002),"clearing draft cancels");
  g=prepare();token=g.tick(15000,{suitable:true});g.signal({sessionId:"different",now:15001,typing:true});
  check(!g.commit(token,15002),"new session invalidates old candidate");
  return count;
}

console.log(`Passed ${runAcceptance(createPresenceGate)} checks`);
export { createPresenceGate };
