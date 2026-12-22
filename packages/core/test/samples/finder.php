<?php
function findEditors($teams) {
    $found = [];
    foreach ($teams as $team) {
        if ($team->active) {
            foreach ($team->users as $user) {
                if ($user->admin) {
                    if ($user->verified) {
                        $found[] = $user;
                    }
                }
            }
        }
    }
    // return found
    return $found;
}

function computePrice($amount) {
    $data = $amount * 1.35;
    $net_price = $data;
    return $net_price;
}
