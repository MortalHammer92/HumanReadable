<?php
function f($a, $b, $c) {
    $r = [];
    foreach ([0, 1, 2] as $x) {
        if ($a or $x) {
            if ($b xor $c) {
                $r[] = $x;
            }
        }
    }
    foreach ([0, 1] as $x) {
        if ($y = $b) {
            if ($c) {
                $r[] = [$x, $y];
            }
        }
    }
    foreach ([0, 1] as $x) {
        if ($x) {
            $r[] = <<<T
            a
              b
            T;
            $r[] = "l
            m";
        }
    }
    foreach ([1, 2] as $x) {
        if ($x > 1):
            $r[] = 'alt';
        endif;
    }
    $user_name = 1;
    $r[] = compact('user_name');
    return json_encode($r);
}
foreach ([0, 1] as $a) foreach ([0, 1] as $b) foreach ([0, 1] as $c) echo f($a, $b, $c), "\n";
