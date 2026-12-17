(function(){
  if(!Object.hasOwn) Object.hasOwn=function(o,k){return Object.prototype.hasOwnProperty.call(o,k)};
  if(!String.prototype.replaceAll) Object.defineProperty(String.prototype,'replaceAll',{configurable:true,writable:true,value:function(a,b){return this.split(a).join(b)}});
  if(!Array.prototype.at) Object.defineProperty(Array.prototype,'at',{configurable:true,writable:true,value:function(i){return this[i<0?this.length+i:i]}});
  for(const proto of [Path2D.prototype,CanvasRenderingContext2D.prototype]){
    if(!proto.roundRect) proto.roundRect=function(x,y,w,h,r){
      r=Math.min(r||0,w/2,h/2);
      if(!r)return this.rect(x,y,w,h);
      this.moveTo(x+r,y);this.arcTo(x+w,y,x+w,y+h,r);this.arcTo(x+w,y+h,x,y+h,r);
      this.arcTo(x,y+h,x,y,r);this.arcTo(x,y,x+w,y,r);this.closePath();
    }
  }
})();
