'use strict';

export const all = (count, predicate) => {
    const result = [];
    for(let i=0; i<count; i++){
        if(predicate(i)) result.push(i);
    }
    return result;
};

export const union = (set, items) => {
    for(const item of items) set.add(item);
    return set;
};

/** A priority queue of arrays, smallest first, compared element by element. */
export class Heap {
    items = [];

    get size(){
        return this.items.length;
    }

    static less(a, b){
        for(let i=0; i<a.length; i++){
            if(a[i] != b[i]) return a[i] < b[i];
        }
        return false;
    }

    push(item){
        const items = this.items;
        let i = items.push(item) - 1;
        while(i > 0){
            const parent = (i-1) >> 1;
            if(!Heap.less(item, items[parent])) break;
            items[i] = items[parent];
            i = parent;
        }
        items[i] = item;
    }

    pop(){
        const items = this.items;
        const top = items[0];
        const last = items.pop();
        if(items.length){
            let i = 0;
            for(;;){
                let child = 2*i+1;
                if(child >= items.length) break;
                if(child+1 < items.length && Heap.less(items[child+1], items[child])) child++;
                if(!Heap.less(items[child], last)) break;
                items[i] = items[child];
                i = child;
            }
            items[i] = last;
        }
        return top;
    }
}
