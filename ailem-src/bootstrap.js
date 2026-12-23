
(function(){if(typeof Element.prototype.replaceChildren!=='function'){Element.prototype.replaceChildren=function(...nodes){while(this.firstChild)this.removeChild(this.firstChild);for(const node of nodes)this.append(node)}}})();
(function(){window.ailemPendingInvite=(/^#aile(?:61|65)=/.test(location.hash))?location.hash:'';if(location.hash.startsWith('#aile'))try{history.replaceState(history.state,'',location.pathname+location.search)}catch(e){}})();
